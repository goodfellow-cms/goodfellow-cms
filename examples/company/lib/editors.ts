// The site's editors, for its admins: who has an account, inviting someone, changing what they may do, and removing
// them. Everything here goes through Better Auth's admin plugin, which checks the caller is an admin, and through
// `editorAsking()`, `authorizeWith()`'s check, which also refuses banned admins, admins acting as someone else, and
// admins without two-factor sign-in.
import { generateRandomString } from "better-auth/crypto";
import {
  editorAsking,
  isMemberRole,
  lockLinks,
  MAX_NAME_LENGTH,
  nameGiven,
  RESET_IDENTIFIER,
  renewLinks,
  retireResetLinks,
  type SiteAuth,
  unlockLinks,
} from "./auth.ts";
import { canSendEmail, type Email, invitationEmail, sendEmail } from "./email.ts";
import type { SiteEnv } from "./env.ts";
import { fromThisSite } from "./sign-out.ts";
import { sitePath } from "./site-path.ts";

/** What someone may do: `admin`, the site's owners, or `editor`. */
export type EditorRole = "admin" | "editor";

/** One person with an account, as the editors page lists them. */
export interface SiteEditor {
  id: string;
  email: string;
  name: string;
  role: EditorRole;
  /** Whether they've chosen a password from their invitation, or were made an admin with one. */
  joined: boolean;
  /** Whether they've turned on two-factor sign-in, which admins need to act as admins. */
  twoFactor: boolean;
}

/** How long an invitation's link works, in hours: long enough to see the email, short enough not to linger. */
export const INVITATION_HOURS = 48;

/** How many people are read from the database at a time. */
const PAGE_SIZE = 200;

/** A problem the page shows, with the HTTP status the API answers with. */
export class EditorsError extends Error {
  override name = "EditorsError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Who's asking, if they're an admin who may manage editors: the request must come from the site's own pages, since
 * a form on another site could otherwise invite someone in an admin's name, and from an admin acting as themselves.
 */
export async function adminAsking(siteAuth: SiteAuth, request: Request): Promise<{ email: string; name: string }> {
  if (request.method !== "GET" && !fromThisSite(request)) {
    throw new EditorsError(403, "Manage editors from the site's own pages.");
  }
  const { editor, admin } = await editorAsking(siteAuth, request);
  if (editor === null) throw new EditorsError(401, "Sign in first.");
  if (editor === false) throw new EditorsError(403, "Only the site's admins can manage its editors.");
  if (editor.role !== "owner") {
    throw new EditorsError(
      403,
      admin
        ? "Turn on two-factor sign-in on your account page first: admins need it to manage editors."
        : "Only the site's admins can manage its editors.",
    );
  }
  return { email: editor.email ?? editor.login, name: editor.name ?? editor.login };
}

function roleOf(value: unknown): EditorRole {
  return value === "admin" ? "admin" : "editor";
}

/** Choosing a password from the invitation's link shows the address is theirs, which marks it verified (lib/auth.ts). */
function editorOf(user: {
  id: string;
  email: string;
  name: string;
  role?: string | null;
  emailVerified: boolean;
  twoFactorEnabled?: boolean | null;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: roleOf(user.role),
    joined: user.emailVerified,
    twoFactor: user.twoFactorEnabled === true,
  } satisfies SiteEditor;
}

/**
 * Every account with `role`, read a page at a time, however many there are, as Better Auth's admin plugin lists them,
 * which checks the caller is an admin.
 */
export async function usersWithRole(siteAuth: SiteAuth, request: Request, role: string) {
  const found = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { users } = await siteAuth.api.listUsers({
      headers: request.headers,
      query: {
        limit: PAGE_SIZE,
        offset,
        sortBy: "id",
        sortDirection: "asc",
        filterField: "role",
        filterOperator: "eq",
        filterValue: role,
      },
    });
    found.push(...users);
    if (users.length < PAGE_SIZE) return found;
  }
}

/**
 * The site's admins and editors, admins first, then by name. Readers who signed up are the subscribers page's
 * (lib/subscribers.ts), so however many there are, they're never listed here.
 */
export async function listEditors(siteAuth: SiteAuth, request: Request): Promise<SiteEditor[]> {
  await adminAsking(siteAuth, request);
  const editors = [
    ...(await usersWithRole(siteAuth, request, "admin")),
    ...(await usersWithRole(siteAuth, request, "editor")),
  ].map(editorOf);
  return editors.sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "admin" ? -1 : 1));
}

/**
 * The editor or admin a change is for, found by their id. A reader's account is the subscribers page's, so the
 * editors page can't change it, invite it again, or remove it.
 */
async function editorById(siteAuth: SiteAuth, userId: string): Promise<SiteEditor> {
  const user =
    typeof userId === "string" && userId ? await (await siteAuth.$context).internalAdapter.findUserById(userId) : null;
  const role = (user as { role?: string | null } | null)?.role;
  if (!user || (role !== "admin" && role !== "editor")) throw new EditorsError(404, "There's no such person.");
  return editorOf(user as Parameters<typeof editorOf>[0]);
}

/** What an admin gives to invite someone. */
export interface Invitation {
  email: string;
  name: string;
  role: EditorRole;
}

/** The invitation as asked, checked, since anyone signed in as an admin can send anything. */
export function invitationFrom(body: unknown): Invitation {
  const given = (body ?? {}) as Record<string, unknown>;
  const email = typeof given.email === "string" ? given.email.trim().toLowerCase() : "";
  const name = typeof given.name === "string" ? given.name.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new EditorsError(400, "Give the person's email address.");
  }
  if (name === "" || name.length > 100) throw new EditorsError(400, "Give the person's name.");
  if (given.role !== undefined && given.role !== "admin" && given.role !== "editor") {
    throw new EditorsError(400, "Choose admin or editor.");
  }
  return { email, name, role: roleOf(given.role) };
}

/**
 * A new single-use link that lets someone who hasn't joined choose a password, as Better Auth's password reset reads
 * it, at the site's own address, never the request's, which a visitor could choose, lasting `hours`: an invitation's,
 * whose `name` and `role` the account takes with it, or a reader's who signed up (lib/sign-up.ts), whose link says the
 * page to go on to, sent only while the account is still a reader's (`readerOnly`). Their earlier links stop working,
 * so one that went astray can't be used later.
 */
export async function passwordLink(
  siteAuth: SiteAuth,
  siteEnv: SiteEnv,
  userId: string,
  {
    hours = INVITATION_HOURS,
    next,
    name,
    role,
    readerOnly = false,
  }: { hours?: number; next?: string; name?: string; role?: Invitation["role"]; readerOnly?: boolean } = {},
): Promise<string> {
  if (!siteEnv.GOODFELLOW_SITE_URL) {
    throw new EditorsError(500, "Set GOODFELLOW_SITE_URL, the site's address, so invitations can link to it.");
  }
  const token = generateRandomString(32);
  const context = await siteAuth.$context;
  const { adapter, internalAdapter } = context;
  // Each link is a row of its own, and the person's others go once it's written, all while the account's lock is held,
  // so a link is never sent while one is being used (lib/auth.ts). A row is never rewritten with a new token: Better
  // Auth consumes a link by its row's id, so a request that found the old token, and ran on past the lock, could
  // otherwise consume the new one.
  const holder = await lockLinks(adapter, userId);
  if (!holder) {
    throw new EditorsError(409, "This person's link is being sent or used at the moment. Try again in a moment.");
  }
  try {
    const found = (await internalAdapter.findUserById(userId)) as {
      emailVerified?: boolean;
      name?: string;
      role?: string | null;
    } | null;
    if (!found) {
      throw new EditorsError(404, "There's no such person.");
    }
    if (found.emailVerified) {
      throw new EditorsError(409, "They've already joined.");
    }
    // An invitation takes over only a reader's account, read again under the lock: two admins inviting the same
    // reader at once both found a reader's before either held it, and the second mustn't give the account its role.
    // A reader's sign-up (`readerOnly`) likewise sends a link only while the account is still a reader's, so one an
    // admin invited meanwhile keeps the invitation's name and link.
    if ((role !== undefined || readerOnly) && !isMemberRole(found.role)) {
      throw new EditorsError(409, "They've already been invited. Send them a new link from the list instead.");
    }
    const now = new Date();
    const row = await adapter.create<{ id: string }>({
      model: "verification",
      data: {
        identifier: `${RESET_IDENTIFIER}${token}`,
        value: userId,
        expiresAt: new Date(now.getTime() + hours * 60 * 60 * 1000),
        createdAt: now,
        updatedAt: now,
      },
    });
    // Under the same lock, so the name an account has is always the one sent with the link that works, and an
    // invitation makes an account that hasn't joined an editor only while no link of its own can be used. The account
    // changes before its other links go, and goes back where they can't be retired, so whatever fails leaves the
    // account as it was with the link it had, never no link at all, and never its new name or role with its old link
    // but where going back fails too (below).
    const changes = { ...(name !== undefined && { name }), ...(role && { role }) };
    const changing = Object.keys(changes).length > 0;
    // When this invitation's change was written, which any later write to the account replaces (Better Auth sets
    // `updatedAt` on every update), so going back can tell whether anyone has changed the account since. It's a
    // millisecond before now, so no later write on this computer's clock, however soon, writes the same time.
    const written = new Date(Date.now() - 1);
    const forgetNew = () =>
      adapter.delete({ model: "verification", where: [{ field: "id", value: row.id }] }).catch(() => undefined);
    try {
      // Renewed just before writing, so an invitation that ran on past the lock's time while someone else took it
      // sends nothing and changes nothing they may have changed since.
      if (!(await renewLinks(adapter, userId, holder))) {
        throw new EditorsError(409, "This person's link is being sent or used at the moment. Try again in a moment.");
      }
      // The account may have been removed since it was read: then nothing is sent.
      if (changing && !(await internalAdapter.updateUser(userId, { ...changes, updatedAt: written }))) {
        throw new EditorsError(404, "There's no such person.");
      }
    } catch (error) {
      await forgetNew();
      throw error;
    }
    try {
      // Renewed again before the other links go, so an invitation that stalled past the lock's time once its change
      // was written retires no link someone else made meanwhile, and goes back below as one whose turn was taken.
      if (!(await renewLinks(adapter, userId, holder))) {
        throw new EditorsError(409, "This person's link is being sent or used at the moment. Try again in a moment.");
      }
      await retireResetLinks(adapter, userId, row.id);
    } catch (error) {
      // The changes go back only while this request still holds the link lock, which it renews as it checks
      // (`renewLinks()`), so the lock's whole time is left for going back, and only where nobody has written to the
      // account since this invitation did (`written`). Changing someone's role (`setRole()`) waits for the link lock
      // and renews it just before writing, so no admin's change comes between the two while it's held; where this
      // request ran past the lock's time (`LINK_LOCK_SECONDS`) and someone took the lock since, the account keeps
      // whatever it holds then, even a role another admin gave it in the same millisecond, on a clock of their own, as
      // `written`, and the invitation's name too, since whoever took the lock may have sent a new link with it. While
      // the lock is held, `written` keeps any other write, such as turning on two-factor sign-in, which changes neither
      // the name nor the role, and the name alone goes back where it's still the invitation's. Like
      // every lock here, this counts on no request stopping for the lock's whole time between renewing it and the
      // write that follows. If going back fails too, the account keeps the invitation's name and role, with the link it
      // had, to the same address, which the invitation would have sent anyway: the database refused two writes in a
      // row, and D1 has no transaction that could hold them together. Admins see the account's new role in the list,
      // and can send a new link from there.
      const previous = Object.fromEntries(
        Object.keys(changes).map((field) => [field, field === "name" ? found.name : (found.role ?? null)]),
      );
      const held = await renewLinks(adapter, userId, holder).catch(() => false);
      const restored = !held
        ? 0
        : await adapter
            .updateMany({
              model: "user",
              where: [
                { field: "id", value: userId },
                { field: "updatedAt", value: written },
              ],
              update: { ...previous, updatedAt: new Date() },
            })
            .catch(() => 0);
      if (held && !restored && name !== undefined) {
        await adapter
          .updateMany({
            model: "user",
            where: [
              { field: "id", value: userId },
              { field: "name", value: name },
            ],
            update: { name: found.name, updatedAt: new Date() },
          })
          .catch(() => undefined);
      }
      await forgetNew();
      throw error;
    }
  } finally {
    await letLinksGo(adapter, userId, holder);
  }
  const link = new URL("/accept-invite/", siteEnv.GOODFELLOW_SITE_URL);
  link.searchParams.set("token", token);
  if (next) link.searchParams.set("next", sitePath(next));
  return link.href;
}

/**
 * Lets the account's links go (`unlockLinks()`) once a change is written or refused, keeping what that came to: where
 * letting go fails, the lock runs out by itself after `LINK_LOCK_SECONDS`, so the change stands, and the person is
 * told what happened to it rather than that something went wrong.
 */
async function letLinksGo(adapter: Parameters<typeof unlockLinks>[0], userId: string, holder: string): Promise<void> {
  try {
    await unlockLinks(adapter, userId, holder);
  } catch (error) {
    console.error(`An account's link lock wasn't let go: ${error instanceof Error ? error.name : "error"}.`);
  }
}

/** What inviting someone did: the email was sent, or, where the site can't send email, the link to send yourself. */
export type Invited = { sent: true } | { sent: false; link: string };

/** Sends the person their link, or hands it to the admin where the site can't send email. */
async function deliver(siteEnv: SiteEnv, email: Email, link: string): Promise<Invited> {
  if (!canSendEmail(siteEnv)) return { sent: false, link };
  try {
    await sendEmail(siteEnv, email);
  } catch {
    throw new EditorsError(
      502,
      "The invitation couldn't be sent. Check the site's email settings, then send it again.",
    );
  }
  return { sent: true };
}

/**
 * Makes an account for the person, with a random password nobody knows, and sends them a link to choose their own.
 * Someone who already has an account is refused, rather than given a new link, unless it's a reader's who never chose
 * a password (lib/sign-up.ts), which anyone could have asked for with their address: that account becomes theirs, as
 * invited, so a stranger's sign-up can't keep an admin from inviting someone.
 */
export async function inviteEditor(
  siteAuth: SiteAuth,
  siteEnv: SiteEnv,
  request: Request,
  invitation: Invitation,
): Promise<Invited> {
  const admin = await adminAsking(siteAuth, request);
  const context = await siteAuth.$context;
  const existing = (await context.internalAdapter.findUserByEmail(invitation.email))?.user as
    | { id: string; emailVerified: boolean; role?: string | null }
    | undefined;
  if (existing && (existing.emailVerified || !isMemberRole(existing.role))) {
    throw new EditorsError(409, `${invitation.email} already has an account.`);
  }
  // A reader who signed up and never chose a password takes the invitation's name and role with its link, under the
  // lock their own links are used under (`passwordLink()`).
  const user = existing
    ? existing
    : (
        await siteAuth.api.createUser({
          headers: request.headers,
          body: {
            email: invitation.email,
            name: invitation.name,
            password: generateRandomString(48),
            role: invitation.role,
          },
        })
      ).user;
  // Where the link can't be made, a new account is left without one, and inviting the address again says it has an
  // account: the editors page lists it as invited, and sending the link again from there reaches them.
  const link = await passwordLink(
    siteAuth,
    siteEnv,
    user.id,
    existing ? { name: invitation.name, role: invitation.role } : {},
  );
  const email = invitationEmail({
    to: invitation.email,
    name: invitation.name,
    invitedBy: admin.name,
    siteUrl: siteEnv.GOODFELLOW_SITE_URL ?? "",
    link,
    hours: INVITATION_HOURS,
  });
  // Where the email can't be sent, a reader's account is already the invitation's and its own link already retired:
  // D1 can't hold the two together, so the editors page lists them as invited and sending the link again reaches them.
  return deliver(siteEnv, email, link);
}

/** Sends someone who hasn't joined yet a new link, for an invitation that ran out or went astray. */
export async function inviteAgain(
  siteAuth: SiteAuth,
  siteEnv: SiteEnv,
  request: Request,
  userId: string,
): Promise<Invited> {
  const admin = await adminAsking(siteAuth, request);
  const editor = await editorById(siteAuth, userId);
  if (editor.joined) throw new EditorsError(409, `${editor.email} has already joined.`);
  const link = await passwordLink(siteAuth, siteEnv, editor.id);
  const email = invitationEmail({
    to: editor.email,
    name: editor.name,
    invitedBy: admin.name,
    siteUrl: siteEnv.GOODFELLOW_SITE_URL ?? "",
    link,
    hours: INVITATION_HOURS,
  });
  return deliver(siteEnv, email, link);
}

/** Refuses a change that would leave the asking admin, or the site, without an admin. */
async function keepAnAdmin(siteAuth: SiteAuth, request: Request, userId: string): Promise<void> {
  const admin = await adminAsking(siteAuth, request);
  const target = await editorById(siteAuth, userId);
  if (target.email === admin.email) {
    throw new EditorsError(409, "You can't change or remove yourself. Ask another admin.");
  }
}

/** Makes someone an admin or an editor. */
export async function setRole(siteAuth: SiteAuth, request: Request, userId: string, role: unknown): Promise<void> {
  if (role !== "admin" && role !== "editor") throw new EditorsError(400, "Choose admin or editor.");
  await keepAnAdmin(siteAuth, request, userId);
  // Under the account's link lock, as an invitation's change of role is (`passwordLink()`), so an invitation that fails
  // and goes back never finds a role that was changed and changed back meanwhile, and takes it for its own.
  const { adapter } = await siteAuth.$context;
  const holder = await lockLinks(adapter, userId);
  if (!holder) {
    throw new EditorsError(409, "This person's link is being sent or used at the moment. Try again in a moment.");
  }
  try {
    // Renewed just before writing, so a request that ran on past the lock's time while someone else took it changes
    // nothing: an invitation that has the lock now may still go back to the account as it found it.
    if (!(await renewLinks(adapter, userId, holder))) {
      throw new EditorsError(409, "This person's link is being sent or used at the moment. Try again in a moment.");
    }
    await siteAuth.api.setRole({ headers: request.headers, body: { userId, role } });
  } finally {
    await letLinksGo(adapter, userId, holder);
  }
}

/** Removes someone's account, which also ends their sessions. */
export async function removeEditor(siteAuth: SiteAuth, request: Request, userId: string): Promise<void> {
  await keepAnAdmin(siteAuth, request, userId);
  await siteAuth.api.removeUser({ headers: request.headers, body: { userId } });
}

/** The API's answer for a problem: its words for a known one, and nothing about anything else. */
export function problemResponse(error: unknown): Response {
  const known = error instanceof EditorsError;
  return Response.json(
    { error: known ? error.message : "Something went wrong. Try again in a moment." },
    { status: known ? error.status : 500, headers: { "cache-control": "no-store" } },
  );
}

/**
 * Accepts an invitation: sets the password the person chose with the invitation's link, which then stops working, as
 * do their other links (`onPasswordReset` in lib/auth.ts), and marks their address as theirs, since the link reached
 * it. A reader who signed up gives their name with it, since whoever typed their address on the sign-up page may have
 * been someone else (lib/sign-up.ts). Answers the same for any link that doesn't work.
 */
export async function acceptInvitation(siteAuth: SiteAuth, request: Request, body: unknown): Promise<void> {
  if (!fromThisSite(request)) throw new EditorsError(403, "Accept the invitation from the site's own pages.");
  const given = (body ?? {}) as Record<string, unknown>;
  const token = typeof given.token === "string" ? given.token : "";
  const password = typeof given.password === "string" ? given.password : "";
  const expired = new EditorsError(
    400,
    "This link has already been used or has run out. Sign up again for a new one, or, if an admin invited you, ask them to send it again.",
  );
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) throw expired;
  const context = await siteAuth.$context;
  const verification = await context.internalAdapter.findVerificationValue(`${RESET_IDENTIFIER}${token}`);
  if (!verification || verification.expiresAt < new Date()) throw expired;
  const userId = verification.value;
  const account = (await context.internalAdapter.findUserById(userId)) as {
    emailVerified?: boolean;
    role?: string | null;
  } | null;
  const naming = account !== null && !account.emailVerified && isMemberRole(account.role);
  const sent = typeof given.name === "string" ? given.name : "";
  const name = sent.trim();
  // The name's length counts as it's sent, spaces and all.
  if (naming && (name === "" || sent.length > MAX_NAME_LENGTH)) {
    throw new EditorsError(400, `Give your name, in ${MAX_NAME_LENGTH} characters at most.`);
  }
  try {
    // Marking them joined, naming them, and retiring their other links happen as the password is set (`onPasswordReset`).
    const choose = () => siteAuth.api.resetPassword({ body: { token, newPassword: password } });
    await (naming ? nameGiven.run(name, choose) : choose());
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 400 && password.length < context.password.config.minPasswordLength) {
      throw new EditorsError(
        400,
        `Choose a password of at least ${context.password.config.minPasswordLength} characters.`,
      );
    }
    if (status === 400) throw expired;
    if (status === 409) throw new EditorsError(409, "Your password is being set at the moment. Try again in a moment.");
    if (status !== undefined) throw error;
    // The database failed, perhaps after the link was used, so trying it again could say it has been. Either all of it
    // was saved, and signing in works, or a new link does, once this try's lock on the account's links runs out.
    console.error(`Setting a password didn't finish: ${error instanceof Error ? error.name : "error"}.`);
    throw new EditorsError(
      500,
      "Something went wrong. Wait a minute, then try signing in with the password you chose. If that doesn't work, sign up again for a new link, or, if an admin invited you, ask them to send it again.",
    );
  }
}
