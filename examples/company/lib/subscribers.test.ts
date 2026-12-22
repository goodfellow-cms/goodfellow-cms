import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Where } from "better-auth";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authorizeWith,
  LINK_LOCK,
  lockLinks,
  MAX_NAME_LENGTH,
  MEMBER_ROLE,
  SIGN_UP_LIMIT,
  unlockLinks,
  VERIFY_ACCOUNT_LIMIT,
} from "./auth.ts";
import { acceptInvitation, EditorsError, inviteEditor, listEditors, removeEditor, setRole } from "./editors.ts";
import { BY_HAND, giveByHand, grant, subscribedUntil } from "./entitlements.ts";
import { SignUpError, signUp, signUpFrom } from "./sign-up.ts";
import { sitePath } from "./site-path.ts";
import { giftFrom, giveSubscription, listSubscribers, removeSubscriber, takeAwaySubscription } from "./subscribers.ts";
import { DAY, fakeResend, linkIn, PASSWORD, SITE, SITE_ENV, testSite as site } from "./testing/site.ts";

/**
 * How long to wait for an email sign-up sends in the background, which makes
 * the account and hashes its password first: seconds on a busy CI runner.
 */
const SENT = { timeout: 15_000 };

afterEach(() => vi.unstubAllGlobals());

/** A sign-up from the site's own sign-up page, from `ip`. */
function signingUp(body: unknown, ip = "192.0.2.1") {
  return new Request(`${SITE}/api/sign-up/`, {
    method: "POST",
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  });
}

/** Chooses a password with a link's token, as the password page does. */
function choose(siteAuth: Parameters<typeof acceptInvitation>[0], token: string, password = PASSWORD, name = "Rita") {
  const request = new Request(`${SITE}/api/accept-invite/`, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin" },
  });
  return acceptInvitation(siteAuth, request, { token, password, name });
}

/** The subscriptions given someone by hand, as the database holds them. */
function byHand(
  adapter: { findMany: (data: { model: string; where: Where[] }) => Promise<unknown[]> },
  userId: string,
) {
  return adapter.findMany({
    model: "entitlement",
    where: [
      { field: "userId", value: userId },
      { field: "reference", value: BY_HAND },
    ],
  });
}

describe("signing up", () => {
  it("makes a reader's account, whose password is chosen from the emailed link, and which can't edit", async () => {
    const sent = fakeResend();
    const { auth, context, signIn, close } = await site();
    try {
      // Better Auth's own sign-up, which takes a password before the address is confirmed, is off.
      const direct = await auth.handler(
        new Request(`${SITE}/api/auth/sign-up/email`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: SITE },
          body: JSON.stringify({ name: "Rita", email: "rita@example.org", password: PASSWORD }),
        }),
      );
      expect(direct.ok).toBe(false);
      expect(await context.internalAdapter.findUserByEmail("rita@example.org")).toBeNull();

      await signUp(
        auth,
        SITE_ENV,
        signingUp({ name: "Visit https://other.example now", email: " Rita@Example.org ", next: "/handbook/" }),
      );
      await vi.waitFor(() => expect(sent).toHaveLength(1), SENT);
      const found = await context.internalAdapter.findUserByEmail("rita@example.org");
      expect(found?.user).toMatchObject({
        role: MEMBER_ROLE,
        emailVerified: false,
        // Anyone can sign up with anyone's address, so nothing they typed names the account.
        name: "rita@example.org",
      });
      expect(sent[0]).toMatchObject({ to: "rita@example.org", subject: "Choose your password for localhost:4321" });
      // Anyone can sign up with anyone's address, so the email says nothing they typed.
      expect(sent[0]?.text).not.toContain("other.example");
      const link = linkIn(sent[0]?.text);
      expect(`${link.origin}${link.pathname}`).toBe(`${SITE}/accept-invite/`);
      expect(link.searchParams.get("next")).toBe("/handbook/");
      // Nobody signs in before a password is chosen from the link, which confirms the address.
      expect((await signIn("rita@example.org")).response.ok).toBe(false);
      const token = link.searchParams.get("token") ?? "";
      // The name is asked for with the password, and one that won't do leaves the link working. Its length counts as
      // it's sent, so spaces can't make a long one fit.
      for (const name of ["", "   ", "R".repeat(MAX_NAME_LENGTH + 1), `a${" ".repeat(MAX_NAME_LENGTH)}`]) {
        await expect(choose(auth, token, PASSWORD, name)).rejects.toMatchObject({ status: 400 });
      }
      await choose(auth, token, PASSWORD, "  Rita Reader ");
      expect((await context.internalAdapter.findUserByEmail("rita@example.org"))?.user).toMatchObject({
        emailVerified: true,
        name: "Rita Reader",
      });
      const { response, cookie } = await signIn("rita@example.org");
      expect(response.status).toBe(200);
      // A reader's account can't edit the site.
      const asking = new Request(`${SITE}/api/goodfellow/session`, { headers: { cookie: cookie ?? "" } });
      expect(await authorizeWith(auth, asking)).toBe(false);
    } finally {
      close();
    }
  });

  it("lets a reader sign up again where the name they gave couldn't be saved", async () => {
    const sent = fakeResend();
    const { auth, context, close } = await site();
    try {
      const user = async () => (await context.internalAdapter.findUserByEmail("rita@example.org"))?.user;
      const token = () => linkIn(sent.at(-1)?.text).searchParams.get("token") ?? "";
      await signUp(auth, SITE_ENV, signingUp({ email: "rita@example.org" }));
      await vi.waitFor(() => expect(sent).toHaveLength(1), SENT);
      const { updateUser } = context.internalAdapter;
      context.internalAdapter.updateUser = () => Promise.reject(new Error("The database is away."));
      await expect(choose(auth, token(), PASSWORD)).rejects.toMatchObject({
        status: 500,
        message: expect.stringMatching(/Wait a minute, then try signing in .* sign up again for a new link/),
      });
      context.internalAdapter.updateUser = updateUser;
      expect(await user()).toMatchObject({ emailVerified: false, name: "rita@example.org" });
      // Once the failed try's hold on the account's links has run out, in 30 seconds.
      const held = [{ field: "id", value: `${LINK_LOCK}${(await user())?.id}` }];
      await context.adapter.deleteMany({ model: "verification", where: held });
      await signUp(auth, SITE_ENV, signingUp({ email: "rita@example.org" }, "203.0.113.9"));
      await vi.waitFor(() => expect(sent).toHaveLength(2), SENT);
      await choose(auth, token(), PASSWORD);
      expect(await user()).toMatchObject({ emailVerified: true, name: "Rita" });
    } finally {
      close();
    }
  });

  it("never lets whoever signed up with someone else's address in, and sends its owner a new link when they sign up", async () => {
    const sent = fakeResend();
    const { auth, context, signIn, close } = await site();
    try {
      // A stranger signs up with Rita's address: they never learn a password that works.
      await signUp(auth, SITE_ENV, signingUp({ name: "Mallory", email: "rita@example.org" }));
      await vi.waitFor(() => expect(sent).toHaveLength(1), SENT);
      expect((await signIn("rita@example.org", "anything the stranger might try")).response.ok).toBe(false);
      // Rita, whose first link ran out, signs up again herself, and gets a new one, which is the one that works.
      await signUp(auth, SITE_ENV, signingUp({ email: "rita@example.org" }, "198.51.100.7"));
      await vi.waitFor(() => expect(sent).toHaveLength(2), SENT);
      const first = linkIn(sent[0]?.text).searchParams.get("token") ?? "";
      const second = linkIn(sent[1]?.text).searchParams.get("token") ?? "";
      await expect(choose(auth, first)).rejects.toThrow(EditorsError);
      await choose(auth, second, "rita's very own password");
      expect((await signIn("rita@example.org", "rita's very own password")).response.status).toBe(200);
      // Her account has the name she gave with her password, not the stranger's, and a reset email greets nobody by name.
      expect((await context.internalAdapter.findUserByEmail("rita@example.org"))?.user.name).toBe("Rita");
      await auth.handler(
        new Request(`${SITE}/api/auth/request-password-reset/`, {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.9" },
          body: JSON.stringify({ email: "rita@example.org" }),
        }),
      );
      await vi.waitFor(() => expect(sent).toHaveLength(3), SENT);
      expect(sent[2]?.subject).toMatch(/^Choose a new password/);
      expect(sent[2]?.text).toMatch(/^Hello,/);
      expect(sent[2]?.text).not.toContain("Mallory");
      sent.pop();
      // Once she has a password, signing up with her address sends nothing more.
      await signUp(auth, SITE_ENV, signingUp({ name: "Mallory", email: "rita@example.org" }, "203.0.113.8"));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(sent).toHaveLength(2);
      expect((await context.internalAdapter.findUserByEmail("rita@example.org"))?.user.emailVerified).toBe(true);
    } finally {
      close();
    }
  });

  it("lets nobody who signs up with someone's address name their account, whichever link they use", async () => {
    const sent = fakeResend();
    const { auth, context, close } = await site();
    try {
      await signUp(auth, SITE_ENV, signingUp({ email: "ann@example.org" }));
      await vi.waitFor(() => expect(sent).toHaveLength(1), SENT);
      // A stranger signs up with her address after her, so it's their sign-up's link that works.
      await signUp(auth, SITE_ENV, signingUp({ name: "Mallory", email: "ann@example.org" }, "198.51.100.7"));
      await vi.waitFor(() => expect(sent).toHaveLength(2), SENT);
      const name = async () => (await context.internalAdapter.findUserByEmail("ann@example.org"))?.user.name;
      expect(await name()).toBe("ann@example.org");
      await choose(auth, linkIn(sent[1]?.text).searchParams.get("token") ?? "", PASSWORD, "Ann");
      expect(await name()).toBe("Ann");
    } finally {
      close();
    }
  });

  it("answers the same for an address that already has an account, and sends an editor's nothing", async () => {
    const sent = fakeResend();
    const { auth, person, close } = await site();
    try {
      await person("eddie@example.org", "editor");
      await person("ivy@example.org", "editor", false);
      for (const email of ["eddie@example.org", "ivy@example.org", "nina@example.org"]) {
        await expect(
          signUp(auth, SITE_ENV, signingUp({ email }, `198.51.100.${email.length}`)),
        ).resolves.toBeUndefined();
      }
      await vi.waitFor(() => expect(sent).toHaveLength(1), SENT);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(sent.map((message) => message.to)).toEqual(["nina@example.org"]);
    } finally {
      close();
    }
  });

  it("sends an account at most its share of links, and lets each address sign up only so often", async () => {
    const sent = fakeResend();
    const { auth, context, close } = await site();
    try {
      // From several addresses, so only the account's own limit holds.
      for (let index = 0; index < VERIFY_ACCOUNT_LIMIT.max + 2; index++) {
        await signUp(auth, SITE_ENV, signingUp({ email: "rita@example.org" }, `198.51.100.${index}`));
        // One after another, as people asking at different times would.
        await vi.waitFor(() => expect(sent).toHaveLength(Math.min(index + 1, VERIFY_ACCOUNT_LIMIT.max)), SENT);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(sent).toHaveLength(VERIFY_ACCOUNT_LIMIT.max);
      // A sign-up that made no link, as while another of the account's is being sent or used, uses none of its share.
      await signUp(auth, SITE_ENV, signingUp({ email: "paul@example.org" }, "192.0.2.50"));
      await vi.waitFor(() => expect(sent).toHaveLength(VERIFY_ACCOUNT_LIMIT.max + 1), SENT);
      const paul = (await context.internalAdapter.findUserByEmail("paul@example.org"))?.user.id ?? "";
      const holder = await lockLinks(context.adapter, paul);
      await signUp(auth, SITE_ENV, signingUp({ name: "Mallory", email: "paul@example.org" }, "192.0.2.51"));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(sent).toHaveLength(VERIFY_ACCOUNT_LIMIT.max + 1);
      await unlockLinks(context.adapter, paul, holder ?? "");
      for (let index = 1; index < VERIFY_ACCOUNT_LIMIT.max; index++) {
        await signUp(auth, SITE_ENV, signingUp({ email: "paul@example.org" }, `192.0.2.${60 + index}`));
        await vi.waitFor(() => expect(sent).toHaveLength(VERIFY_ACCOUNT_LIMIT.max + 1 + index), SENT);
      }
      // From one address, only so many sign-ups at all, whatever their addresses.
      const before = sent.length;
      for (let index = 0; index < SIGN_UP_LIMIT.max; index++) {
        await signUp(auth, SITE_ENV, signingUp({ email: `n${index}@example.org` }, "203.0.113.1"));
      }
      // Their emails are sent after answering, and must be before the database closes.
      await vi.waitFor(() => expect(sent).toHaveLength(before + SIGN_UP_LIMIT.max), SENT);
      const over = signUp(auth, SITE_ENV, signingUp({ email: "over@example.org" }, "203.0.113.1"));
      await expect(over).rejects.toMatchObject({ status: 429 });
    } finally {
      close();
    }
  });

  it("is refused where the site can't send email, from other sites, and for an address that won't do", async () => {
    const { EMAIL_PROVIDER: _, ...withoutEmail } = SITE_ENV;
    const { auth, context, close } = await site(withoutEmail);
    try {
      const refused = signUp(auth, withoutEmail, signingUp({ email: "rita@example.org" }));
      await expect(refused).rejects.toMatchObject({ status: 503 });
      expect(await context.internalAdapter.findUserByEmail("rita@example.org")).toBeNull();
      const elsewhere = new Request(`${SITE}/api/sign-up/`, {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
        body: "{}",
      });
      await expect(signUp(auth, SITE_ENV, elsewhere)).rejects.toMatchObject({ status: 403 });
    } finally {
      close();
    }
    expect(() => signUpFrom({ email: "not an address" })).toThrow(SignUpError);
    expect(signUpFrom({ name: "Rita", email: "a@example.org", next: "//other.example/" })).toEqual({
      email: "a@example.org",
      next: "/",
    });
  });

  it("lets an admin invite an address someone signed up with but never chose a password for", async () => {
    const sent = fakeResend();
    const { auth, context, olive, asking, close } = await site();
    try {
      await signUp(auth, SITE_ENV, signingUp({ name: "Mallory", email: "ivy@example.org" }));
      await vi.waitFor(() => expect(sent).toHaveLength(1), SENT);
      await inviteEditor(auth, SITE_ENV, asking(olive), { email: "ivy@example.org", name: "Ivy", role: "editor" });
      await vi.waitFor(() => expect(sent).toHaveLength(2), SENT);
      expect((await context.internalAdapter.findUserByEmail("ivy@example.org"))?.user).toMatchObject({
        name: "Ivy",
        role: "editor",
      });
      // The sign-up's link stops working: only the invitation's sets the password.
      const signedUp = linkIn(sent[0]?.text).searchParams.get("token") ?? "";
      await expect(choose(auth, signedUp)).rejects.toThrow(EditorsError);
      // Someone who has chosen a password is refused, as before.
      await choose(auth, linkIn(sent[1]?.text).searchParams.get("token") ?? "");
      const again = inviteEditor(auth, SITE_ENV, asking(olive), {
        email: "ivy@example.org",
        name: "Ivy",
        role: "editor",
      });
      await expect(again).rejects.toMatchObject({ status: 409 });
    } finally {
      close();
    }
  });

  it("sends a sign-up's link to an address an admin has invited since the sign-up read it, never", async () => {
    const sent = fakeResend();
    const { auth, context, olive, asking, close } = await site();
    const { findUserByEmail } = context.internalAdapter;
    const { deleteMany } = context.adapter;
    try {
      await signUp(auth, SITE_ENV, signingUp({ name: "Mallory", email: "ivy@example.org" }));
      await vi.waitFor(() => expect(sent).toHaveLength(1), SENT);
      const reader = await findUserByEmail.call(context.internalAdapter, "ivy@example.org");
      await inviteEditor(auth, SITE_ENV, asking(olive), { email: "ivy@example.org", name: "Ivy", role: "editor" });
      await vi.waitFor(() => expect(sent).toHaveLength(2), SENT);
      // Signing up again reads the account as it was before the invitation, as where the two came at once.
      context.internalAdapter.findUserByEmail = (async () => reader) as unknown as typeof findUserByEmail;
      let letGo = false;
      context.adapter.deleteMany = (async (query: Parameters<typeof deleteMany>[0]) => {
        const where = query.where ?? [];
        if (where.some((w) => String(w.value).startsWith("link-lock:")) && where.some((w) => w.field === "value")) {
          letGo = true;
        }
        return deleteMany.call(context.adapter, query);
      }) as typeof deleteMany;
      await signUp(auth, SITE_ENV, signingUp({ name: "Mallory", email: "ivy@example.org" }, "192.0.2.2"));
      await vi.waitFor(() => expect(letGo).toBe(true), SENT);
      context.internalAdapter.findUserByEmail = findUserByEmail;
      context.adapter.deleteMany = deleteMany;
      expect(sent).toHaveLength(2);
      expect((await findUserByEmail.call(context.internalAdapter, "ivy@example.org"))?.user).toMatchObject({
        name: "Ivy",
        role: "editor",
      });
      // The invitation's link still sets the password.
      await choose(auth, linkIn(sent[1]?.text).searchParams.get("token") ?? "");
    } finally {
      context.internalAdapter.findUserByEmail = findUserByEmail;
      context.adapter.deleteMany = deleteMany;
      close();
    }
  });

  it("makes a reader an editor only once the invitation's link is theirs, never while their own is being used", async () => {
    const sent = fakeResend();
    const { auth, context, olive, asking, close } = await site();
    try {
      await signUp(auth, SITE_ENV, signingUp({ name: "Mallory", email: "ivy@example.org" }));
      await vi.waitFor(() => expect(sent).toHaveLength(1), SENT);
      const ivy = (await context.internalAdapter.findUserByEmail("ivy@example.org"))?.user;
      if (!ivy) throw new Error("No account was made.");
      // As if Ivy were choosing her password with the sign-up's link at that moment.
      const holder = await lockLinks(context.adapter, ivy.id);
      const invitation = { email: "ivy@example.org", name: "Ivy", role: "editor" as const };
      await expect(inviteEditor(auth, SITE_ENV, asking(olive), invitation)).rejects.toMatchObject({ status: 409 });
      expect((await context.internalAdapter.findUserById(ivy.id)) as unknown).toMatchObject({
        name: "ivy@example.org",
        role: MEMBER_ROLE,
      });
      await unlockLinks(context.adapter, ivy.id, holder ?? "");
      await inviteEditor(auth, SITE_ENV, asking(olive), invitation);
      expect((await context.internalAdapter.findUserById(ivy.id)) as unknown).toMatchObject({
        name: "Ivy",
        role: "editor",
      });
    } finally {
      close();
    }
  });

  it("only ever sends someone on to a page of this site", () => {
    expect(sitePath("/handbook/?a=1#b")).toBe("/handbook/?a=1#b");
    for (const elsewhere of [
      "https://other.example/",
      "//other.example/",
      "/\\other.example",
      // Paths that come out as another site's address once dot segments are taken out.
      "/.//other.example/",
      "/a/..//other.example",
      "/%2e//other.example",
      "/./\\other.example",
      "javascript:alert(1)",
      "",
    ]) {
      expect(sitePath(elsewhere)).toBe("/");
    }
    expect(sitePath(undefined, "/admin/")).toBe("/admin/");
  });
});

describe("the editors page", () => {
  it("lists only editors and admins, and can't change or remove a reader's account", async () => {
    const { auth, person, olive, close } = await site();
    try {
      const readerId = await person("rita@example.org", MEMBER_ROLE);
      await person("eddie@example.org", "editor");
      const request = new Request(`${SITE}/api/editors/`, { headers: { cookie: olive ?? "" } });
      expect((await listEditors(auth, request)).map((editor) => editor.email)).toEqual([
        "olive@example.org",
        "eddie@example.org",
      ]);
      const changing = new Request(`${SITE}/api/editors/`, {
        method: "PATCH",
        headers: { cookie: olive ?? "", "sec-fetch-site": "same-origin" },
      });
      await expect(setRole(auth, changing, readerId, "editor")).rejects.toMatchObject({ status: 404 });
      await expect(removeEditor(auth, changing, readerId)).rejects.toMatchObject({ status: 404 });
    } finally {
      close();
    }
  });
});

describe("the subscribers page", () => {
  it("lists readers, and gives and takes away a subscription by hand, leaving one that was paid for", async () => {
    const { auth, context, person, asking, olive, close } = await site();
    try {
      const ritaId = await person("rita@example.org", MEMBER_ROLE);
      const paulId = await person("paul@example.org", MEMBER_ROLE);
      const eddieId = await person("eddie@example.org", "editor");
      await grant(context.adapter, {
        userId: paulId,
        kind: "subscription",
        reference: "prod_monthly",
        expiresAt: null,
      });
      // A period an editor paid for long ago, which stays recorded, but isn't a subscription now.
      const ellaId = await person("ella@example.org", "editor");
      await grant(context.adapter, {
        userId: ellaId,
        kind: "subscription",
        reference: "stripe:sub_old",
        expiresAt: new Date(Date.now() - DAY),
      });
      const until = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
      await giveSubscription(auth, asking(olive), giftFrom({ email: "Rita@Example.org", until }));
      await giveSubscription(auth, asking(olive), giftFrom({ email: "eddie@example.org" }));
      expect((await subscribedUntil(context.adapter, ritaId))?.toISOString().slice(0, 10)).toBe(until);
      expect(await subscribedUntil(context.adapter, eddieId)).toBeNull();
      const listed = await listSubscribers(auth, asking(olive, "GET"));
      expect(listed.map((subscriber) => [subscriber.email, subscriber.subscriptions.map((one) => one.byHand)])).toEqual(
        [
          ["eddie@example.org", [true]],
          ["paul@example.org", [false]],
          ["rita@example.org", [true]],
        ],
      );
      // Giving again replaces what was given, never adding a second.
      await giveSubscription(auth, asking(olive), giftFrom({ email: "rita@example.org" }));
      expect(await subscribedUntil(context.adapter, ritaId)).toBeNull();
      expect((await listSubscribers(auth, asking(olive, "GET")))[2]?.subscriptions).toHaveLength(1);
      await takeAwaySubscription(auth, asking(olive, "DELETE"), ritaId);
      await takeAwaySubscription(auth, asking(olive, "DELETE"), paulId);
      expect(await subscribedUntil(context.adapter, ritaId)).toBeUndefined();
      expect(await subscribedUntil(context.adapter, paulId)).toBeNull();
      // An editor with no subscription isn't a reader, so drops off the list, while an account with no role is a
      // reader's, subscribing or not.
      await takeAwaySubscription(auth, asking(olive, "DELETE"), eddieId);
      const noraId = await person("nora@example.org", MEMBER_ROLE);
      await context.internalAdapter.updateUser(noraId, { role: null });
      expect((await listSubscribers(auth, asking(olive, "GET"))).map((subscriber) => subscriber.email)).toEqual([
        "paul@example.org",
        "nora@example.org",
        "rita@example.org",
      ]);
    } finally {
      close();
    }
  });

  it("leaves one subscription given by hand where two are given at once", async () => {
    const { context, person, close } = await site();
    try {
      const ritaId = await person("rita@example.org", MEMBER_ROLE);
      const later = new Date(Date.now() + 30 * DAY);
      await Promise.all([giveByHand(context.adapter, ritaId, null), giveByHand(context.adapter, ritaId, later)]);
      expect(await byHand(context.adapter, ritaId)).toHaveLength(1);
    } finally {
      close();
    }
  });

  it("changes the subscription given before rather than taking it away first", async () => {
    const { context, person, close } = await site();
    try {
      const ritaId = await person("rita@example.org", MEMBER_ROLE);
      const soon = new Date(Date.now() + 3 * DAY);
      const later = new Date(Date.now() + 30 * DAY);
      await giveByHand(context.adapter, ritaId, soon);
      // A database that would refuse a new row can't take the gift away.
      const refusing = { ...context.adapter, create: () => Promise.reject(new Error("Refused.")) };
      await giveByHand(refusing, ritaId, later);
      expect((await subscribedUntil(context.adapter, ritaId))?.toISOString()).toBe(later.toISOString());
      expect(await byHand(context.adapter, ritaId)).toHaveLength(1);
      // Where there's none to change, the refusal is this gift's own.
      const nedId = await person("ned@example.org", MEMBER_ROLE);
      await expect(giveByHand(refusing, nedId, later)).rejects.toThrow("Refused.");
      expect(await subscribedUntil(context.adapter, nedId)).toBeUndefined();
    } finally {
      close();
    }
  });

  it("changes another admin's gift where it's added in between", async () => {
    const { context, person, close } = await site();
    try {
      const ritaId = await person("rita@example.org", MEMBER_ROLE);
      const later = new Date(Date.now() + 30 * DAY);
      let first = true;
      const crossing = {
        ...context.adapter,
        updateMany: async (data: Parameters<typeof context.adapter.updateMany>[0]) => {
          if (!first) return context.adapter.updateMany(data);
          first = false;
          // Nothing to change yet, then another admin's gift, with no end, lands before this one is added.
          await giveByHand(context.adapter, ritaId, null);
          return 0;
        },
      };
      await giveByHand(crossing, ritaId, later);
      expect(await byHand(context.adapter, ritaId)).toHaveLength(1);
      expect((await subscribedUntil(context.adapter, ritaId))?.toISOString()).toBe(later.toISOString());
    } finally {
      close();
    }
  });

  it("keeps the newest of the subscriptions given someone by hand before the database held one each", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      const dir = join(import.meta.dirname, "../migrations/sqlite");
      const names = (await readdir(dir)).sort();
      const once = names.findIndex((name) => name.endsWith("_by-hand-once.sql"));
      for (const name of names.slice(0, once)) db.exec(await readFile(join(dir, name), "utf8"));
      db.exec(`insert into "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
        values ('u1', 'Rita', 'rita@example.org', 1, '2026-11-01', '2026-11-01')`);
      for (const [id, reference, createdAt] of [
        ["e1", BY_HAND, "2026-11-01T00:00:00.000Z"],
        ["e2", BY_HAND, "2026-11-03T00:00:00.000Z"],
        ["e3", BY_HAND, "2026-11-02T00:00:00.000Z"],
        ["e4", "stripe:sub_1", "2026-11-01T00:00:00.000Z"],
      ]) {
        db.prepare(
          `insert into "entitlement" ("id", "userId", "kind", "reference", "createdAt") values (?, 'u1', 'subscription', ?, ?)`,
        ).run(id, reference, createdAt);
      }
      for (const name of names.slice(once)) db.exec(await readFile(join(dir, name), "utf8"));
      expect(
        db
          .prepare(`select "id" from "entitlement" order by "id"`)
          .all()
          .map((row) => row.id),
      ).toEqual(["e2", "e4"]);
      expect(() =>
        db
          .prepare(
            `insert into "entitlement" ("id", "userId", "kind", "reference", "createdAt") values ('e5', 'u1', 'subscription', ?, '2026-11-04')`,
          )
          .run(BY_HAND),
      ).toThrow(/UNIQUE/);
    } finally {
      db.close();
    }
  });

  it("removes only readers' accounts, and is for the site's admins, from its own pages", async () => {
    const { auth, context, person, asking, signIn, olive, close } = await site();
    try {
      const ritaId = await person("rita@example.org", MEMBER_ROLE);
      const eddieId = await person("eddie@example.org", "editor");
      await expect(removeSubscriber(auth, asking(olive, "DELETE"), eddieId)).rejects.toMatchObject({ status: 409 });
      // An account with no role is a reader's on both pages: listed as one with a subscription, and removable.
      const noneId = await person("nora@example.org", MEMBER_ROLE);
      await context.internalAdapter.updateUser(noneId, { role: null });
      await giveSubscription(auth, asking(olive), { email: "nora@example.org", until: null });
      const nora = (await listSubscribers(auth, asking(olive, "GET"))).find((one) => one.id === noneId);
      expect(nora?.role).toBe(MEMBER_ROLE);
      await removeSubscriber(auth, asking(olive, "DELETE"), noneId);
      expect(await context.internalAdapter.findUserById(noneId)).toBeNull();
      const eddie = (await signIn("eddie@example.org")).cookie;
      const rita = (await signIn("rita@example.org")).cookie;
      for (const cookie of [eddie, rita, undefined]) {
        await expect(listSubscribers(auth, asking(cookie, "GET"))).rejects.toBeInstanceOf(EditorsError);
        await expect(
          giveSubscription(auth, asking(cookie), { email: "rita@example.org", until: null }),
        ).rejects.toBeInstanceOf(EditorsError);
      }
      await expect(
        giveSubscription(auth, asking(olive, "POST", "cross-site"), { email: "rita@example.org", until: null }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        giveSubscription(auth, asking(olive), { email: "nobody@example.org", until: null }),
      ).rejects.toMatchObject({ status: 404 });
      await removeSubscriber(auth, asking(olive, "DELETE"), ritaId);
      expect(await context.internalAdapter.findUserById(ritaId)).toBeNull();
    } finally {
      close();
    }
  });

  it("takes a day it lasts to the end of, today or later, or none", () => {
    const now = new Date("2026-11-13T12:00:00Z");
    expect(giftFrom({ email: " Rita@Example.org " }, now)).toEqual({ email: "rita@example.org", until: null });
    // To the end of the day chosen, UTC, which the page shows as that day.
    expect(giftFrom({ email: "rita@example.org", until: "2026-12-01" }, now).until?.toISOString()).toBe(
      "2026-12-01T23:59:59.999Z",
    );
    expect(giftFrom({ email: "rita@example.org", until: "2026-11-13" }, now).until?.toISOString()).toBe(
      "2026-11-13T23:59:59.999Z",
    );
    // Late in the day west of UTC, where it's already tomorrow there, tomorrow where the admin is can be chosen.
    const evening = new Date("2026-11-14T02:00:00Z");
    expect(giftFrom({ email: "rita@example.org", until: "2026-11-14" }, evening).until?.toISOString()).toBe(
      "2026-11-14T23:59:59.999Z",
    );
    for (const body of [
      { email: "not an address" },
      { email: "rita@example.org", until: "2026-02-30" },
      { email: "rita@example.org", until: "2026-11-12" },
      { email: "rita@example.org", until: "tomorrow" },
      { email: "rita@example.org", until: 5 },
    ]) {
      expect(() => giftFrom(body, now)).toThrow(EditorsError);
    }
  });
});
