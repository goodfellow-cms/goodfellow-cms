/**
 * Goodfellow's sign-in worker: editors sign in with GitHub, and the admin
 * panel gets a token for one repository, with only the permissions it needs,
 * lasting an hour. It stores nothing: the person's own GitHub token is revoked
 * as soon as they've signed in, and the session the browser keeps says only
 * who they are and which site it's for, sealed so it can't be changed.
 *
 * The admin panel asks:
 * 1. `GET /github/check`: can this page sign in here at all?
 * 2. `GET /github/start`: sends the person to GitHub, which comes back to
 *    `/github/callback`, which goes back to the admin panel with a grant. With
 *    `install=1`, GitHub's page installs Goodfellow first, and signs them in too.
 * 3. `POST /github/session`: the grant and the PKCE verifier only that tab
 *    knows, for a session and the first token.
 * 4. `POST /github/token`: the session, for a new token, about once an hour,
 *    checking the person still edits the site each time.
 *
 * Where a site keeps its content in a repository of its own, both ask with
 * `code`, its code repository, and get a second token for it too, which can
 * only read it and its workflow runs, or for an owner, run them: once the
 * code's `goodfellow.config.tsx` names the site's repository, and GitHub says
 * the person can see the code repository (or for an owner, publish to it).
 * The session keeps the first code repository it asks about, and gives
 * tokens for that one alone.
 *
 * The site setup page signs in the same way, with `/github/setup/*` creating
 * the repository. Creating it needs the person's own token, so the setup
 * page's session keeps it, sealed. It's revoked once the repository exists
 * (both, for a site whose content has a repository of its own). The worker
 * refuses the session after half an hour, so the token can't be used after
 * that, but it stores nothing, so it can't revoke a token whose setup was left
 * unfinished: that one stays good at GitHub until GitHub's own expiry (eight
 * hours where the app's user tokens expire), only inside a session nobody can
 * open any more.
 */

import { isLoopbackHost, isPrivateHost } from "@goodfellow-cms/core";
import { boundedText } from "@goodfellow-cms/core/server";
import { pkcs8Key } from "@goodfellow-cms/github/app";
import githubAppJwt from "universal-github-app-jwt";
import {
  type App,
  type GitHubConfig,
  GitHubError,
  github,
  githubJson,
  installationToken,
  isRepositoryName,
  type Permissions,
  repoPath,
  revokeUserToken,
  type UserTokens,
  userTokens,
} from "./github.js";
import { countedAddress } from "./network-address.js";
import { base64UrlEncode, challengeFor, createSealer, type Sealer } from "./seal.js";
import { createSelfSetup } from "./self-setup.js";

export interface WorkerEnv {
  /** For GitHub Enterprise and tests. Defaults to `https://api.github.com`. */
  GITHUB_API?: string;
  /** For GitHub Enterprise and tests. Defaults to `https://github.com`. */
  GITHUB_WEB?: string;
  /** The everyday app, which editors sign in with: what `PERMISSIONS.edit` asks for (Contents and Pull requests to write, and reading the rest). */
  EDIT_APP_ID?: string;
  EDIT_APP_SLUG?: string;
  EDIT_CLIENT_ID?: string;
  EDIT_CLIENT_SECRET?: string;
  EDIT_PRIVATE_KEY?: string;
  /** The owners' app, for the Editors, Domain and Updates screens and creating sites: what `PERMISSIONS.owner` and `PERMISSIONS.setup` ask for. */
  OWNER_APP_ID?: string;
  OWNER_APP_SLUG?: string;
  OWNER_CLIENT_ID?: string;
  OWNER_CLIENT_SECRET?: string;
  OWNER_PRIVATE_KEY?: string;
  /** 32 random bytes, base64-encoded, which seal sessions. Changing it signs everyone out. */
  SESSION_KEY?: string;
  /** Addresses of setup pages allowed to create sites, separated by commas, such as `https://goodfellowcms.com`. */
  SETUP_ORIGINS?: string;
  /**
   * The only addresses tokens may go to, separated by commas, such as
   * `https://example.org,https://admin.example.org`. Where it's set, an address
   * the site's files name gets tokens only if it's listed here too, since
   * editors can change those files; owners' sign-ins to listed addresses also
   * skip the page that asks first.
   */
  ALLOWED_ORIGINS?: string;
  /**
   * The name the worker is deployed under in Cloudflare, which the Deploy to
   * Cloudflare copy's deploy script passes, so its setup page (`/setup`) can
   * find it in the owner's account and write its secrets. Workers set up from a
   * computer don't have it, and have no setup page.
   */
  WORKER_NAME?: string;
  /**
   * A random value the deploy script gives each deploy, which the setup page looks for in the worker it finds by name,
   * so a worker of the same name in another account the token reaches isn't taken for this one.
   */
  WORKER_ID?: string;
  /** For tests. Defaults to Cloudflare's API, `https://api.cloudflare.com/client/v4`. */
  CLOUDFLARE_API?: string;
  /**
   * Cloudflare's rate limiter (`ratelimits` in `wrangler.jsonc`), which limits
   * how often one address may ask for checks, sign-ins, and tokens, since each
   * can cost a request signed as the app, and every site's tokens share the
   * app's hourly limit. Without it, nothing is limited.
   */
  LOOKUPS?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export interface WorkerOptions {
  /** For tests: where requests to GitHub go. */
  fetch?: typeof fetch;
  now?: () => number;
  /** For tests: waits this long, as between asking GitHub again for a repository it doesn't show yet. */
  sleep?: (ms: number) => Promise<void>;
  /** For tests: where the worker says what GitHub answered when it can't go on. Defaults to `console.error`. */
  log?: (line: string) => void;
  /** For tests: how many repositories' installations and addresses it remembers. Defaults to `MAX_REMEMBERED`. */
  maxRemembered?: number;
}

/**
 * How long to wait before each new attempt at a token for a repository just created: GitHub can take a few seconds
 * to give an installation a new repository, and until then refuses tokens for it as one it can't reach.
 */
export const NEW_REPOSITORY_WAITS = [1_000, 2_000, 3_000, 4_000, 5_000];

/**
 * What GitHub said, cut short: its message where it gave one as text, or, where GitHub couldn't be reached, the
 * worker's own words for why. Nothing where neither.
 */
function said(error: GitHubError): string {
  if (typeof error.body.message === "string") return error.body.message.slice(0, 200);
  return error.status === 0 ? error.message.slice(0, 200) : "";
}

/** Whether GitHub refused a token for a repository because the installation can't reach it, or can't yet. */
function unreachableRepository(error: unknown): boolean {
  return (
    error instanceof GitHubError &&
    error.status === 422 &&
    /does not exist or is not accessible/i.test(error.body.message ?? "")
  );
}

type Purpose = "edit" | "owner" | "setup";

/** Why the worker can't help, which the admin panel turns into plain words. */
export type SignInProblem =
  | "not-installed"
  | "no-address"
  | "wrong-address"
  | "local-address"
  | "no-access"
  | "cant-publish"
  | "not-owner"
  | "invalid"
  | "cancelled"
  | "unavailable"
  | "bad-request"
  | "name-taken"
  | "name-invalid"
  | "not-allowed";

/**
 * What each kind of sign-in's tokens may do. Editors' tokens can't change
 * workflows or the repository's settings. Checks and Commit statuses show
 * when Cloudflare Pages has built the site.
 */
export const PERMISSIONS: Record<Purpose, Permissions> = {
  edit: {
    contents: "write",
    // Submitting a draft for review opens a pull request.
    pull_requests: "write",
    metadata: "read",
    deployments: "read",
    actions: "read",
    pages: "read",
    checks: "read",
    statuses: "read",
  },
  owner: {
    administration: "write",
    pages: "write",
    actions: "write",
    // The nightly build setting, a repository variable the site's workflow reads. GitHub names the permission
    // Variables in its settings and `actions_variables` everywhere else, and refuses an app asking for `variables`.
    actions_variables: "write",
    contents: "read",
    metadata: "read",
  },
  setup: {
    administration: "write",
    contents: "write",
    workflows: "write",
    pages: "write",
    secrets: "write",
    // Starting a full-stack site's first workflow, which puts it online. The owners' app has it already.
    actions: "write",
    metadata: "read",
  },
};

/**
 * Permissions added since the apps were first set up, which installations
 * accept only when someone approves them on GitHub. Until then, tokens are
 * made without them, and the admin panel does without what they're for.
 */
export const LATER_PERMISSIONS: Partial<Record<Purpose, string[]>> = {
  edit: ["checks", "statuses", "pull_requests"],
  owner: ["actions_variables"],
  setup: ["secrets"],
};

/** `permissions` without those an installation may not have accepted yet. */
function withoutLater(purpose: Purpose, permissions: Permissions): Permissions {
  const later = new Set(LATER_PERMISSIONS[purpose] ?? []);
  return Object.fromEntries(Object.entries(permissions).filter(([name]) => !later.has(name)));
}

/**
 * What tokens for a site's code repository may do, where its content is kept
 * in a repository of its own: read its updates' runs and its files, and for
 * owners, run its update workflow. Never change its code.
 */
export const CODE_PERMISSIONS: Record<"edit" | "owner", Permissions> = {
  edit: { actions: "read", contents: "read", metadata: "read" },
  owner: { actions: "write", contents: "read", metadata: "read" },
};

/** The file a site's code repository names its content repository in. */
const CONFIG_FILE = "goodfellow.config.tsx";

const STATE_LIFETIME = 10 * 60_000;
const GRANT_LIFETIME = 5 * 60_000;
const SESSION_LIFETIME = 12 * 3_600_000;
const REMEMBERED_SESSION_LIFETIME = 30 * 24 * 3_600_000;
/** The setup page's session, which holds the person's own token, lasts only as long as creating a site takes. */
const SETUP_SESSION_LIFETIME = 30 * 60_000;
/** The most a request's body may hold: a session, a code and a repository's name and description are far less. */
const MAX_BODY = 64 * 1024;

/** The person signed in, as the admin panel shows them and commits name them. */
export interface SignedInUser {
  id: number;
  login: string;
  name?: string;
  avatarUrl?: string;
  /** GitHub's private address for them, so commits link to their account without showing their email. */
  email: string;
}

interface StateData {
  purpose: Purpose;
  repo?: string;
  return: string;
  challenge: string;
  remember: boolean;
  /** Sent to GitHub's install page first, so the return address can only be checked once it's back. */
  install?: boolean;
  /**
   * The page reads the grant from after the `#` (newer admin panels ask with `fragment=1`), so it never
   * reaches a server's logs; older ones read it from the query.
   */
  fragment?: boolean;
  /**
   * The hash of `STATE_COOKIE` in the browser that started the sign-in, which the callback must come back to: a
   * state someone else started can't be handed to another browser through GitHub's sign-in link.
   */
  browser: string;
}

interface SessionData {
  purpose: Purpose;
  repo?: string;
  /** When the person signed in, after which the session lasts no longer than its lifetime, however often it's used. */
  signedInAt?: number;
  /** The only address the session's tokens go to. */
  origin: string;
  remember: boolean;
  user: SignedInUser;
  /** The person's own GitHub token: only in the setup page's session, which needs it to create the repository. */
  tokens?: UserTokens;
  /**
   * The code repository the session first asked a token for, whether it was given or not. Tokens are given for it
   * alone, so one session can't ask about repository after repository.
   */
  codeRepo?: string;
}

interface GrantData extends SessionData {
  challenge: string;
}

/**
 * The setup page's grant, which goes back to it in the address: GitHub's
 * one-time code, which `/github/session` exchanges, rather than the person's
 * token, so no token is ever in an address, a browser's history, or a log.
 */
interface SetupGrantData extends Omit<SessionData, "user" | "tokens"> {
  purpose: "setup";
  challenge: string;
  code: string;
}

class Problem extends Error {
  constructor(
    readonly problem: SignInProblem,
    readonly status: number,
    readonly extra: Record<string, string> = {},
  ) {
    super(problem);
  }
}

/**
 * A failure after the setup page's repository was made, which the answer names (`created`), so the page can say the
 * repository is there rather than offer a name that's taken now.
 */
class AfterCreated extends Error {
  constructor(
    readonly created: string,
    readonly failure: unknown,
  ) {
    super("after-created");
  }
}

const CHALLENGE = /^[\w-]{43}$/;

/**
 * Addresses on the computer itself: tokens are never given to them, since `goodfellow dev` and `next dev` don't need
 * one. Read by core's `isLoopbackHost()`, as everything else that keeps out this computer's addresses does, so a
 * trailing dot (`localhost.`) or another spelling of `127.0.0.1` reads the same.
 */
export function isLocalAddress(origin: string): boolean {
  try {
    return isLoopbackHost(new URL(origin).hostname);
  } catch {
    return true;
  }
}

/**
 * Addresses on a private network, or not on the internet at all, as well as the computer's own (core's
 * `isPrivateHost()`), which the worker never asks for a site's description, since what's there isn't the public site.
 */
export function isPrivateAddress(origin: string): boolean {
  try {
    return isPrivateHost(new URL(origin).hostname);
  } catch {
    return true;
  }
}

/**
 * An address tokens may go to, and the paths of the page there that signs in:
 * the admin panel, under the address's own path or the origin's root, or the
 * token broker's page itself. A sign-in comes back only to one of them, never
 * to another page at the origin, where an editor's redirect could pass the
 * grant on.
 */
interface SiteAddress {
  origin: string;
  paths: string[];
}

/** The paths the admin panel is served at under `base`, as hosts serve its page. */
function adminPaths(base: string): string[] {
  const root = base.replace(/\/?$/, "/");
  return [`${root}admin`, `${root}admin/`, `${root}admin/index.html`, `${root}admin.html`];
}

/** Where the admin panel signs in at an address whose own path is `path`: under it, or at the origin's root. */
function adminAddress(origin: string, ...bases: string[]): SiteAddress {
  return { origin, paths: [...new Set(["/", ...bases].flatMap(adminPaths))] };
}

/** The path of an address, with a trailing slash, or `/`. */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/?$/, "/");
  } catch {
    return "/";
  }
}

function originOf(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
}

/** The person as the admin panel sees them: GitHub's id isn't needed there. */
function publicUser({ login, name, avatarUrl, email }: SignedInUser) {
  return { login, name, avatarUrl, email };
}

const PAGE_MESSAGES: Partial<Record<SignInProblem, string>> = {
  "not-installed":
    "Goodfellow isn't installed on the site's repository, perhaps because another was chosen. Go back to the admin panel and install it again, choosing the site.",
  "no-address":
    "The site's settings don't have its address yet, so signing in with GitHub can't check where to come back to.",
  "wrong-address": "This isn't the address the site's settings list, so signing in with GitHub can't come back here.",
  "local-address":
    "Signing in with GitHub works only on the published site. Sign in with an access token here instead.",
  invalid: "Signing in took too long. Go back and try again.",
  cancelled: "Signing in was cancelled. Go back to the admin panel and try again.",
  "bad-request": "This sign-in link isn't complete. Go back and try again.",
  unavailable: "Signing in with GitHub isn't working right now. Go back and sign in with an access token instead.",
};

function page(problem: SignInProblem, status = 400): Response {
  const message = PAGE_MESSAGES[problem] ?? PAGE_MESSAGES.unavailable;
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Couldn't sign in</title><main style="font: 16px/1.5 system-ui, sans-serif; max-width: 36rem; margin: 4rem auto; padding: 0 1rem"><h1>Couldn't sign in</h1><p>${message}</p></main></html>`,
    { status, headers: PAGE_HEADERS },
  );
}

/** Headers for the worker's own pages, which nothing may show in a frame. */
const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
};

/** The cookie that shows an owner's sign-in was continued from the worker's own page, in the same browser. */
const CONFIRM_COOKIE = "__Host-goodfellow_confirm";

/**
 * A random value kept in the browser that starts a sign-in, whose hash the sign-in's state carries, so only that
 * browser can finish it. `Lax`, since GitHub sends the person back to the callback from its own pages.
 */
const STATE_COOKIE = "__Host-goodfellow_state";

/**
 * The browser's `STATE_COOKIE`, where it has one that looks right, so sign-ins started in two of its tabs both
 * finish, or a new one, with the cookie to set, kept as long as the newest state.
 */
function stateCookie(request: Request): { value: string; header: string } {
  const kept = cookie(request, STATE_COOKIE);
  const value =
    kept && /^[\w-]{22,64}$/.test(kept) ? kept : base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
  return {
    value,
    header: `${STATE_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${STATE_LIFETIME / 1000}`,
  };
}

/** The hash of a `STATE_COOKIE` value, as a sign-in's state carries it. */
async function browserHash(value: string): Promise<string> {
  return base64UrlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * The page an owner's sign-in shows before going to GitHub, which may sign
 * them in without asking: an editor can change the addresses the site's files
 * name, so the owner sees where the token would go, and continues only from
 * here, with a cookie a link from elsewhere can't set.
 */
function confirmPage(url: URL, repo: string, origin: string, nonce: string): Response {
  const next = new URL(url);
  next.searchParams.set("confirm", nonce);
  const body = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in as an owner?</title><main style="font: 16px/1.5 system-ui, sans-serif; max-width: 36rem; margin: 4rem auto; padding: 0 1rem"><h1>Sign in as an owner?</h1><p>You're signing in with GitHub as an owner of <strong>${escapeHtml(repo)}</strong>, so the admin panel at <strong>${escapeHtml(origin)}</strong> can manage the site's editors, domain, and updates.</p><p>Only continue if you opened the admin panel at that address yourself. If a link brought you here, close this page.</p><p><a href="${escapeHtml(next.href)}" style="display: inline-block; padding: 0.5rem 1rem; border-radius: 0.375rem; background: #1f2937; color: #fff; text-decoration: none">Continue to GitHub</a></p></main></html>`;
  return new Response(body, {
    status: 200,
    headers: {
      ...PAGE_HEADERS,
      "set-cookie": `${CONFIRM_COOKIE}=${nonce}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=600`,
    },
  });
}

function cookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

/** How long a check before signing in trusts the site's addresses it last read. */
const ADDRESS_CHECK_MS = 2 * 60_000;

/** How long the site's description has to answer, and the most of it read: addresses come from editors. */
const DESCRIPTION_TIMEOUT_MS = 5_000;
const MAX_DESCRIPTION_BYTES = 1_000_000;

/**
 * How many repositories' installations and addresses a worker remembers.
 * Anyone can ask about any repository, so past this the longest remembered
 * are forgotten, and asking about many costs only the asker's own requests.
 */
export const MAX_REMEMBERED = 1_000;

/** What `WorkerEnv.LOOKUPS` limits: each can cost a request signed as the app. */
const LIMITED_PATHS = new Set(["/github/check", "/github/start", "/github/token", "/github/session"]);

/** How long a worker remembers that the app isn't installed on a repository. */
export const MISSED_INSTALLATION_MS = 60_000;

/** Sets `key` in `map`, forgetting the entry set longest ago where it holds `max` already. */
export function remember<K, V>(map: Map<K, V>, key: K, value: V, max = MAX_REMEMBERED): void {
  map.delete(key);
  while (map.size >= max) {
    const oldest = map.keys().next();
    if (oldest.done) break;
    map.delete(oldest.value);
  }
  map.set(key, value);
}

export function createWorker(options: WorkerOptions = {}) {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const log = options.log ?? ((line: string) => console.error(line));
  const maxRemembered = options.maxRemembered ?? MAX_REMEMBERED;
  const sealers = new Map<string, Promise<Sealer>>();
  // `turn` counts lookups as they start, so one that ends after a later one began never replaces what that one found.
  // Where the app isn't installed is kept apart, so asking about many repositories never forgets where it is.
  const installations = new Map<string, { id: number; at: number; turn: number }>();
  const missedInstallations = new Map<string, { at: number; turn: number }>();
  let lookups = 0;
  // Sites' addresses as the last check found them, so checks anyone can ask for don't each cost GitHub requests.
  const checkedAddresses = new Map<string, { addresses: SiteAddress[]; at: number }>();

  async function handle(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const requestOrigin = request.headers.get("origin") ?? undefined;
    const cors = {
      "access-control-allow-origin": requestOrigin ?? "*",
      "access-control-allow-methods": "GET, POST",
      "access-control-allow-headers": "content-type",
      vary: "origin",
    };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", "cache-control": "no-store", ...cors },
      });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const config: GitHubConfig = {
      api: (env.GITHUB_API ?? "https://api.github.com").replace(/\/$/, ""),
      web: (env.GITHUB_WEB ?? "https://github.com").replace(/\/$/, ""),
      fetch: options.fetch ?? ((input, init) => fetch(input, init)),
    };
    const origins = (list: string | undefined) =>
      (list ?? "")
        .split(",")
        .map((origin) => origin.trim().replace(/\/$/, ""))
        .filter(Boolean);
    const setupOrigins = origins(env.SETUP_ORIGINS);
    const allowedOrigins = origins(env.ALLOWED_ORIGINS);

    const apps: Partial<Record<"edit" | "owner", App>> = {};
    if (env.EDIT_APP_ID && env.EDIT_CLIENT_ID && env.EDIT_CLIENT_SECRET && env.EDIT_PRIVATE_KEY) {
      apps.edit = {
        id: env.EDIT_APP_ID,
        slug: env.EDIT_APP_SLUG ?? "",
        clientId: env.EDIT_CLIENT_ID,
        clientSecret: env.EDIT_CLIENT_SECRET,
        privateKey: env.EDIT_PRIVATE_KEY,
      };
    }
    if (env.OWNER_APP_ID && env.OWNER_CLIENT_ID && env.OWNER_CLIENT_SECRET && env.OWNER_PRIVATE_KEY) {
      apps.owner = {
        id: env.OWNER_APP_ID,
        slug: env.OWNER_APP_SLUG ?? "",
        clientId: env.OWNER_CLIENT_ID,
        clientSecret: env.OWNER_CLIENT_SECRET,
        privateKey: env.OWNER_PRIVATE_KEY,
      };
    }

    function appFor(purpose: Purpose): App {
      const app = purpose === "edit" ? apps.edit : apps.owner;
      if (!app) throw new Problem("unavailable", 503);
      return app;
    }

    function installUrl(app: App): string {
      return `${config.web}/apps/${encodeURIComponent(app.slug)}/installations/new`;
    }

    /** A token for calling GitHub as the app itself, such as to make installation tokens. */
    async function jwtFor(app: App): Promise<string> {
      return (await githubAppJwt({ id: app.id, privateKey: pkcs8Key(app.privateKey), now: Math.floor(now() / 1000) }))
        .token;
    }

    function sealer(): Promise<Sealer> {
      const key = env.SESSION_KEY ?? "";
      let found = sealers.get(key);
      if (!found) {
        found = createSealer(key, now);
        found.catch(() => sealers.delete(key));
        sealers.set(key, found);
      }
      return found.catch(() => {
        throw new Problem("unavailable", 503);
      });
    }

    /**
     * The app's installation on a repository, or `undefined` if it isn't installed there. Remembered for five
     * minutes, and where it isn't installed, for a minute (`MISSED_INSTALLATION_MS`): anyone can ask about any
     * repository, and each lookup is a request signed as the app, sharing the hourly limit that every site's tokens
     * are made within. `fresh` asks GitHub whatever is remembered, as where the app has just been installed.
     */
    async function installationFor(app: App, repo: string, fresh = false): Promise<number | undefined> {
      const key = `${app.id}:${repo.toLowerCase()}`;
      const found = installations.get(key);
      const missed = missedInstallations.get(key);
      if (!fresh && found && now() - found.at < 5 * 60_000) return found.id;
      if (!fresh && missed && now() - missed.at < MISSED_INSTALLATION_MS) return undefined;
      const turn = ++lookups;
      const keep = (id: number | undefined): number | undefined => {
        const current = installations.get(key);
        const currentMiss = missedInstallations.get(key);
        const latest = Math.max(current?.turn ?? 0, currentMiss?.turn ?? 0);
        if (latest >= turn) return current && current.turn >= (currentMiss?.turn ?? 0) ? current.id : undefined;
        if (id === undefined) {
          installations.delete(key);
          remember(missedInstallations, key, { at: now(), turn }, maxRemembered);
        } else {
          missedInstallations.delete(key);
          remember(installations, key, { id, at: now(), turn }, maxRemembered);
        }
        return id;
      };
      try {
        const { id } = await githubJson<{ id: number }>(config, `/repos/${repoPath(repo)}/installation`, {
          auth: { bearer: await jwtFor(app) },
        });
        return keep(id);
      } catch (error) {
        if (error instanceof GitHubError && error.status === 404) {
          return keep(undefined);
        }
        throw error;
      }
    }

    /**
     * `make` called with the app's installation on the repository. Where GitHub
     * refuses the remembered installation, as it does once the app is
     * uninstalled or the repository taken out of it, it's looked up again, so
     * the person is told to install the app rather than that signing in isn't
     * working.
     */
    async function withInstallation<T>(
      app: App,
      repo: string,
      make: (installation: number) => Promise<T>,
      fresh = false,
    ): Promise<T> {
      const installation = await installationFor(app, repo, fresh);
      if (installation === undefined) throw new Problem("not-installed", 409, { installUrl: installUrl(app) });
      try {
        return await make(installation);
      } catch (error) {
        if (!(error instanceof GitHubError && (error.status === 404 || error.status === 422))) throw error;
        const current = await installationFor(app, repo, true);
        if (current === undefined) throw new Problem("not-installed", 409, { installUrl: installUrl(app) });
        if (current === installation) throw error;
        return make(current);
      }
    }

    /**
     * The addresses tokens may go to: the Site address in the site's settings
     * (`content/site.json`), read with an installation token, and the admin
     * address and the site's other copies, such as staging, that the site's
     * build names there, if it has them, each with the paths a sign-in may
     * come back to. Empty without a Site address.
     */
    async function siteAddresses(repo: string, token: string): Promise<SiteAddress[]> {
      let url: string | undefined;
      try {
        const response = await github(config, `/repos/${repoPath(repo)}/contents/content/site.json`, {
          auth: { bearer: token },
          accept: "application/vnd.github.raw+json",
        });
        const settings = JSON.parse(await response.text()) as { url?: unknown };
        url = typeof settings.url === "string" ? settings.url : undefined;
      } catch (error) {
        if (error instanceof GitHubError && error.status !== 404) throw error;
      }
      const site = url && originOf(url);
      // A site on a private network isn't one the worker can check, or give tokens to.
      if (!url || !site || isPrivateAddress(site)) return [];
      const { admin, broker, copies = [] } = await describedAddresses(url);
      const base = pathOf(url);
      // A site with a token broker signs in only there, so its tokens never reach the site's own pages.
      const addresses: SiteAddress[] = broker
        ? [{ origin: broker.origin, paths: [broker.path, `${broker.path}index.html`] }]
        : [
            adminAddress(site, base),
            ...(admin ? [adminAddress(admin.origin, base, admin.path)] : []),
            ...copies.map((copy) => adminAddress(copy.origin, base, copy.path)),
          ];
      const merged = new Map<string, SiteAddress>();
      for (const address of addresses) {
        const known = merged.get(address.origin);
        merged.set(address.origin, {
          origin: address.origin,
          paths: [...new Set([...(known?.paths ?? []), ...address.paths])],
        });
      }
      const all = [...merged.values()];
      return allowedOrigins.length > 0 ? all.filter((address) => allowedOrigins.includes(address.origin)) : all;
    }

    /**
     * The admin address, token broker, and other copies of the site in its
     * description (`goodfellow-site.json`, which builds write from the site's
     * config) at the Site address, where editors sign in when the site has
     * them. Tokens already go to the Site address, so what it serves names no
     * address editors couldn't. A site without one (none there, or sent
     * elsewhere) has none of them; a description that can't be read just now
     * is `unavailable`, since a token broker it names keeps tokens from the
     * site's own pages, which reading nothing would give them to.
     */
    async function describedAddresses(siteUrl: string): Promise<{
      admin?: { origin: string; path: string };
      broker?: { origin: string; path: string };
      copies?: Array<{ origin: string; path: string }>;
    }> {
      let text: string | undefined;
      try {
        const response = await config.fetch(new URL("goodfellow-site.json", siteUrl.replace(/\/?$/, "/")).href, {
          redirect: "manual",
          signal: AbortSignal.timeout(DESCRIPTION_TIMEOUT_MS),
        });
        // Answers that say there's no description: not there, or sent elsewhere. Every build writes one, so a refusal
        // (401, 403) means the host kept it from the worker, which may hide a token broker, and is `unavailable`.
        if ([404, 410].includes(response.status) || (response.status >= 300 && response.status < 400)) {
          await response.body?.cancel().catch(() => {});
          return {};
        }
        text = response.ok ? await boundedText(response, MAX_DESCRIPTION_BYTES) : undefined;
      } catch {
        text = undefined;
      }
      if (text === undefined) throw new Problem("unavailable", 503);
      // Hosts that answer every address with the site's own page (a single-page app's rewrite) have no description.
      // Anything else must be a description: an empty answer, `null`, or a list says nothing of a token broker.
      if (text.trimStart().startsWith("<")) return {};
      try {
        const parsed: unknown = JSON.parse(text);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
          throw new Error("Not a description.");
        const description = parsed as {
          admin?: { url?: unknown };
          broker?: { url?: unknown };
          copies?: unknown;
        };
        const address = (url: unknown) => {
          const origin = typeof url === "string" ? originOf(url) : undefined;
          return typeof url === "string" && origin && !isLocalAddress(origin)
            ? { origin, path: pathOf(url) }
            : undefined;
        };
        const admin = address(description.admin?.url);
        const broker = address(description.broker?.url);
        // A token broker that's named but can't be used (on this computer, say) still keeps tokens from the
        // site's own pages, so it's never read as no broker.
        if (description.broker?.url !== undefined && !broker) throw new Problem("unavailable", 503);
        const copies = (Array.isArray(description.copies) ? description.copies : [])
          .map(address)
          .filter((found): found is { origin: string; path: string } => found !== undefined);
        return { ...(admin && { admin }), ...(broker && { broker }), ...(copies.length > 0 && { copies }) };
      } catch {
        throw new Problem("unavailable", 503);
      }
    }

    /**
     * Checks that the app is installed on the repository and that `origin` is
     * the site's own address, its admin address, another copy's, or its token
     * broker's, and, given the `path` a sign-in comes back to, that it's the
     * page there that signs in.
     */
    async function checkSite(
      purpose: Purpose,
      repo: string,
      origin: string | undefined,
      path?: string,
      fresh = false,
    ): Promise<number> {
      if (!origin || !originOf(origin) || isLocalAddress(origin)) throw new Problem("local-address", 403);
      const app = appFor(purpose);
      const verdict = (addresses: SiteAddress[], installation: number) => {
        if (addresses.length === 0) throw new Problem("no-address", 409);
        const address = addresses.find((known) => known.origin === origin);
        if (!address || (path !== undefined && !address.paths.includes(path))) throw new Problem("wrong-address", 403);
        return installation;
      };
      // Checks before signing in can be asked for by anyone, so they read the site's addresses at most every
      // couple of minutes. Giving a token always reads them again (`issue()`).
      const key = repo.toLowerCase();
      const checked = checkedAddresses.get(key);
      if (checked && now() - checked.at < ADDRESS_CHECK_MS) {
        const installation = await installationFor(app, repo, fresh);
        if (installation === undefined) throw new Problem("not-installed", 409, { installUrl: installUrl(app) });
        return verdict(checked.addresses, installation);
      }
      const jwt = await jwtFor(app);
      const { installation, reader } = await withInstallation(
        app,
        repo,
        async (installation) => ({
          installation,
          reader: await installationToken(config, jwt, installation, repo, { contents: "read", metadata: "read" }),
        }),
        fresh,
      );
      let addresses: SiteAddress[];
      try {
        addresses = await siteAddresses(repo, reader.token);
      } finally {
        await revoke(reader.token);
      }
      remember(checkedAddresses, key, { addresses, at: now() }, maxRemembered);
      return verdict(addresses, installation);
    }

    async function revoke(token: string): Promise<void> {
      await github(config, "/installation/token", { method: "DELETE", auth: { bearer: token } }).catch(() => {});
    }

    function checkSetupOrigin(origin: string | undefined): void {
      if (!origin || !setupOrigins.includes(origin)) throw new Problem("wrong-address", 403);
    }

    async function readBody(): Promise<Record<string, unknown>> {
      const text = await boundedText(request, MAX_BODY);
      if (text === undefined) throw new Problem("bad-request", 413);
      try {
        const body = JSON.parse(text) as unknown;
        if (body && typeof body === "object") return body as Record<string, unknown>;
      } catch {
        // Answered below.
      }
      throw new Problem("bad-request", 400);
    }

    async function openSession(body: Record<string, unknown>, purpose?: Purpose): Promise<SessionData> {
      const session = await (await sealer()).open<SessionData>("session", body.session);
      if (!session) throw new Problem("invalid", 401);
      if (session.origin !== requestOrigin) throw new Problem("wrong-address", 403);
      if (purpose && session.purpose !== purpose) throw new Problem("bad-request", 400);
      return session;
    }

    /** A session sealed again, lasting until its lifetime since the person signed in, never longer. */
    async function sealSession(session: SessionData): Promise<string> {
      const lifetime =
        session.purpose === "setup"
          ? SETUP_SESSION_LIFETIME
          : session.remember
            ? REMEMBERED_SESSION_LIFETIME
            : SESSION_LIFETIME;
      // Sessions from before `signedInAt` count from now.
      const signedInAt = session.signedInAt ?? now();
      const left = signedInAt + lifetime - now();
      if (left <= 0) throw new Problem("invalid", 401);
      return (await sealer()).seal("session", { ...session, signedInAt }, left);
    }

    /** What the person may do on the repository, as GitHub says. */
    function allowed(purpose: Purpose, permissions: { push?: boolean; admin?: boolean } | undefined): void {
      if (purpose === "edit" && !permissions?.push) throw new Problem("cant-publish", 403);
      if (purpose === "owner" && !permissions?.admin) throw new Problem("not-owner", 403);
    }

    /** Whether the person may do what the sign-in is for, asked with their own token as they sign in. */
    async function checkAccess(purpose: Purpose, repo: string, token: string): Promise<void> {
      let found: { permissions?: { push?: boolean; admin?: boolean } };
      try {
        found = await githubJson(config, `/repos/${repoPath(repo)}`, { auth: { bearer: token } });
      } catch (error) {
        if (error instanceof GitHubError && error.status === 401) throw new Problem("invalid", 401);
        if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
          throw new Problem("no-access", 403);
        }
        throw error;
      }
      allowed(purpose, found.permissions);
    }

    /** Whether the person still may, asked with an installation token, since the worker keeps no token of theirs. */
    async function checkStillAllowed(session: SessionData, repo: string, token: string): Promise<void> {
      let found: {
        permission?: string;
        user?: { id?: number; permissions?: { push?: boolean; admin?: boolean } };
      };
      try {
        found = await githubJson(
          config,
          `/repos/${repoPath(repo)}/collaborators/${encodeURIComponent(session.user.login)}/permission`,
          { auth: { bearer: token } },
        );
      } catch (error) {
        if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
          throw new Problem("no-access", 403);
        }
        throw error;
      }
      // GitHub gives a login up when its account is renamed or deleted, and another account can take it: the
      // session is the account it was made for, by its number, never whoever has its login now.
      if (found.user?.id !== session.user.id) throw new Problem("no-access", 403);
      const permission = found.permission ?? "none";
      allowed(session.purpose, {
        push: found.user?.permissions?.push ?? ["admin", "maintain", "write"].includes(permission),
        admin: found.user?.permissions?.admin ?? permission === "admin",
      });
    }

    /**
     * A token for the session's repository, for the address it was issued to,
     * once GitHub says the person still edits the site (or owns it, for an
     * owner's sign-in), and the session to use next time.
     */
    /** A token with a purpose's permissions, or, for an installation that hasn't accepted the later ones, without them. */
    async function purposeToken(jwt: string, installation: number, repo: string, purpose: Purpose) {
      try {
        return await installationToken(config, jwt, installation, repo, PERMISSIONS[purpose]);
      } catch (error) {
        // Asked again without the permissions added later only where GitHub refused permissions: it answers 422 for a
        // repository the installation can't reach, too, where asking for less wouldn't help.
        const refusedPermissions =
          error instanceof GitHubError && error.status === 422 && !unreachableRepository(error);
        if (!refusedPermissions || !LATER_PERMISSIONS[purpose]) throw error;
        return installationToken(config, jwt, installation, repo, withoutLater(purpose, PERMISSIONS[purpose]));
      }
    }

    /**
     * A setup token for a repository just created. GitHub can take a few seconds to give the installation a new
     * repository, and until then refuses tokens for it with 422, so it's asked again after each of the waits; any 422
     * counts, since GitHub doesn't promise its wording. An installation that hasn't accepted the Secrets permission yet
     * gets one without, which the setup page explains.
     */
    async function newRepositoryToken(jwt: string, installation: number, repo: string) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await purposeToken(jwt, installation, repo, "setup");
        } catch (error) {
          const wait = NEW_REPOSITORY_WAITS[attempt];
          if (!(error instanceof GitHubError && error.status === 422) || wait === undefined) throw error;
          await sleep(wait);
        }
      }
    }

    async function issue(session: SessionData, code?: unknown) {
      const repo = session.repo;
      if (!repo) throw new Problem("bad-request", 400);
      const app = appFor(session.purpose);
      const jwt = await jwtFor(app);
      const issued = await withInstallation(app, repo, (installation) =>
        purposeToken(jwt, installation, repo, session.purpose),
      );
      // Anything that fails before the token is handed over revokes it, so no token is left that nobody holds.
      try {
        await checkStillAllowed(session, repo, issued.token);
        // Checked every time, since the site's address can change, and its old address shouldn't keep getting tokens.
        if (!(await siteAddresses(repo, issued.token)).some((address) => address.origin === session.origin)) {
          throw new Problem("wrong-address", 403);
        }
        const codeName = codeFor(session, code);
        // The session keeps the code repository it first asked about, so its later tokens are for that one alone.
        const sealed = await sealSession(codeName ? { ...session, codeRepo: codeName } : session);
        // Last, so nothing after it can fail and leave the code repository's token unheld.
        const codeToken = codeName ? await issueCode(session, codeName) : undefined;
        return {
          session: sealed,
          token: issued.token,
          expiresAt: issued.expiresAt,
          user: publicUser(session.user),
          ...(codeToken && { code: codeToken }),
        };
      } catch (error) {
        await revoke(issued.token);
        throw error;
      }
    }

    /**
     * The code repository a token may be asked for: the one asked, if it's the one the session first asked about, or
     * the session hasn't asked about one. Each one asked about can cost requests signed as the app, so a session can't
     * ask about another, even where it wasn't given a token for the first. Sessions are kept by the browser, so one
     * sealed before it asked about any can be sent again; the limit on how often one address may ask bounds those.
     */
    function codeFor(session: SessionData, code: unknown): string | undefined {
      const repo = session.repo;
      if (typeof code !== "string" || !isRepositoryName(code) || !repo || code.toLowerCase() === repo.toLowerCase()) {
        return undefined;
      }
      if (session.purpose === "setup") return undefined;
      if (session.codeRepo !== undefined && session.codeRepo.toLowerCase() !== code.toLowerCase()) return undefined;
      return code;
    }

    /** Whether the person may use the code repository as the token would, asked with that token. */
    async function mayUseCode(session: SessionData, code: string, token: string): Promise<boolean> {
      const auth = { bearer: token };
      const found = await githubJson<{ permission?: string; user?: { id?: number } }>(
        config,
        `/repos/${repoPath(code)}/collaborators/${encodeURIComponent(session.user.login)}/permission`,
        { auth },
      );
      // The account the session was made for, as `checkStillAllowed()` asks, not whoever has its login now.
      const permission = found.user?.id === session.user.id ? (found.permission ?? "none") : "none";
      if (session.purpose === "owner") return ["admin", "maintain", "write"].includes(permission);
      if (permission !== "none") return true;
      // Anyone can see a public repository's updates.
      const repository = await githubJson<{ private?: boolean }>(config, `/repos/${repoPath(code)}`, { auth });
      return repository.private === false;
    }

    /** Whether the code repository is the site's: its config names the site's repository, as its backend. */
    async function namesSite(code: string, site: string, token: string): Promise<boolean> {
      const response = await github(config, `/repos/${repoPath(code)}/contents/${CONFIG_FILE}`, {
        auth: { bearer: token },
        accept: "application/vnd.github.raw+json",
      });
      return (await response.text()).toLowerCase().includes(JSON.stringify(site.toLowerCase()));
    }

    /**
     * A token for the site's code repository, or `undefined` where the worker
     * can't give one: Goodfellow isn't installed there, it isn't this site's
     * code, or the person can't see it. Signing in works either way.
     */
    async function issueCode(session: SessionData, code: string) {
      const repo = session.repo;
      if (!repo || session.purpose === "setup") return undefined;
      const app = appFor(session.purpose);
      const installation = await installationFor(app, code);
      if (installation === undefined) return undefined;
      let issued: { token: string; expiresAt: string } | undefined;
      let given = false;
      try {
        issued = await installationToken(
          config,
          await jwtFor(app),
          installation,
          code,
          CODE_PERMISSIONS[session.purpose],
        );
        if ((await namesSite(code, repo, issued.token)) && (await mayUseCode(session, code, issued.token))) {
          given = true;
          return issued;
        }
      } catch (error) {
        if (!(error instanceof GitHubError)) throw error;
      } finally {
        // Whatever stopped it, a token that isn't given is revoked, so none is left that nobody holds.
        if (issued && !given) await revoke(issued.token);
      }
      return undefined;
    }

    /** Who a person's own GitHub token belongs to, as sessions keep them. */
    async function signedInUser(token: string): Promise<SignedInUser> {
      const found = await githubJson<{ id: number; login: string; name?: string | null; avatar_url?: string }>(
        config,
        "/user",
        { auth: { bearer: token } },
      );
      return {
        id: found.id,
        login: found.login,
        name: found.name ?? undefined,
        avatarUrl: found.avatar_url,
        email: `${found.id}+${found.login}@users.noreply.github.com`,
      };
    }

    function backTo(state: StateData, params: Record<string, string>): Response {
      const target = new URL(state.return);
      if (state.fragment) {
        // In the query of the page's own screen address, such as `#/settings/editors?goodfellow_sign_in=…`.
        const hash = target.hash.slice(1);
        const at = hash.indexOf("?");
        const query = new URLSearchParams(at === -1 ? "" : hash.slice(at + 1));
        for (const [key, value] of Object.entries(params)) query.set(key, value);
        target.hash = `${at === -1 ? hash : hash.slice(0, at)}?${query}`;
      } else {
        for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
      }
      return new Response(null, { status: 302, headers: { location: target.toString(), "cache-control": "no-store" } });
    }

    async function userInstallations(token: string) {
      type Installation = { id: number; account: { login: string; type: string }; repository_selection: string };
      const found: Installation[] = [];
      for (let page = 1; page <= 10; page++) {
        const { installations = [] } = await githubJson<{ installations?: Installation[] }>(
          config,
          `/user/installations?per_page=100&page=${page}`,
          { auth: { bearer: token } },
        );
        found.push(...installations);
        if (installations.length < 100) break;
      }
      return found;
    }

    try {
      const path = url.pathname.replace(/\/$/, "");

      const setupPage = await createSelfSetup({
        fetch: config.fetch,
        github: { api: config.api, web: config.web },
        now,
      }).handle(request, env);
      if (setupPage) return setupPage;

      if (path === "" || path === "/health") {
        return json({
          ok: Boolean(apps.edit && env.SESSION_KEY),
          apps: Object.fromEntries(Object.entries(apps).map(([kind, app]) => [kind, { slug: app.slug }])),
        });
      }

      // Checks, sign-ins, and tokens can each cost a request signed as the app, which every site's tokens share.
      if (LIMITED_PATHS.has(path) && env.LOOKUPS) {
        // Cloudflare shares a limiter's counts between an account's workers that name the same namespace, so each
        // worker counts under its own address.
        const key = `${url.host} ${countedAddress(request.headers.get("cf-connecting-ip"))}`;
        // A limiter that can't answer leaves signing in working.
        const { success } = await env.LOOKUPS.limit({ key }).catch(() => ({ success: true }));
        if (!success) {
          // A sign-in is a page the browser went to, so it gets a page to read, not an answer for a script.
          if (path === "/github/start") return page("unavailable", 429);
          throw new Problem("unavailable", 429);
        }
      }

      if (path === "/github/check" && request.method === "GET") {
        const purpose = url.searchParams.get("purpose") === "owner" ? "owner" : "edit";
        const repo = url.searchParams.get("repo") ?? "";
        if (!isRepositoryName(repo)) throw new Problem("bad-request", 400);
        await checkSite(purpose, repo, requestOrigin);
        return json({ ok: true });
      }

      if (path === "/github/start" && request.method === "GET") {
        const params = url.searchParams;
        const purposeParam = params.get("purpose");
        const purpose: Purpose = purposeParam === "owner" || purposeParam === "setup" ? purposeParam : "edit";
        const back = params.get("return") ?? "";
        const origin = originOf(back);
        const backPath = origin ? new URL(back).pathname : "";
        const challenge = params.get("challenge") ?? "";
        const repo = params.get("repo") ?? undefined;
        if (!origin || !CHALLENGE.test(challenge) || (purpose !== "setup" && !isRepositoryName(repo ?? ""))) {
          return page("bad-request");
        }
        const install = params.get("install") === "1";
        try {
          if (purpose === "setup") checkSetupOrigin(origin);
          else {
            // Until it's installed, the site's settings can't be read, so installing checks the address on the way back.
            if (!install) await checkSite(purpose, repo ?? "", origin, backPath);
            else if (isLocalAddress(origin)) throw new Problem("local-address", 403);
          }
        } catch (error) {
          if (error instanceof Problem) return page(error.problem, error.status);
          throw error;
        }
        if (purpose === "owner" && !allowedOrigins.includes(origin)) {
          const nonce = cookie(request, CONFIRM_COOKIE);
          if (!nonce || params.get("confirm") !== nonce) {
            const fresh = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
            return confirmPage(url, repo ?? "", origin, fresh);
          }
        }
        const browser = stateCookie(request);
        const state: StateData = {
          browser: await browserHash(browser.value),
          purpose,
          ...(purpose !== "setup" && { repo }),
          return: back,
          challenge,
          // An owner's sign-in is kept only while the page is open, so nothing a link says makes it last longer.
          remember: purpose !== "owner" && params.get("remember") === "1",
          ...(install && { install }),
          ...(params.get("fragment") === "1" && { fragment: true }),
        };
        const sealed = await (await sealer()).seal("state", state, STATE_LIFETIME);
        const app = appFor(purpose);
        // GitHub's install page signs the person in too, since the apps ask for that, and comes back to the callback.
        const location = install
          ? `${installUrl(app)}?${new URLSearchParams({ state: sealed })}`
          : `${config.web}/login/oauth/authorize?${new URLSearchParams({
              client_id: app.clientId,
              redirect_uri: `${url.origin}/github/callback`,
              state: sealed,
            })}`;
        return new Response(null, {
          status: 302,
          headers: { location, "cache-control": "no-store", "set-cookie": browser.header },
        });
      }

      if (path === "/github/callback" && request.method === "GET") {
        const state = await (await sealer()).open<StateData>("state", url.searchParams.get("state"));
        if (!state) return page("invalid");
        // Only the browser that started this sign-in may finish it.
        const browser = cookie(request, STATE_COOKIE);
        if (!browser || !state.browser || (await browserHash(browser)) !== state.browser) return page("invalid");
        const code = url.searchParams.get("code");
        const app = appFor(state.purpose);
        if (!code && url.searchParams.get("installation_id")) {
          // Installed without signing in, as GitHub does when an installation was only changed: sign in now.
          const query = new URLSearchParams({
            client_id: app.clientId,
            redirect_uri: `${url.origin}/github/callback`,
            state: url.searchParams.get("state") ?? "",
          });
          return new Response(null, {
            status: 302,
            headers: { location: `${config.web}/login/oauth/authorize?${query}`, "cache-control": "no-store" },
          });
        }
        const origin = new URL(state.return).origin;
        // Coming back from installing, the return address isn't known to be the site's until it's looked up afresh
        // below, so whatever goes wrong before then is a page here, never a redirect.
        const installing = Boolean(state.install && state.repo);
        if (!code) {
          if (installing) return page("cancelled");
          return backTo(state, { goodfellow_sign_in_error: "cancelled" });
        }
        if (state.purpose === "setup") {
          const grant: SetupGrantData = {
            purpose: "setup",
            origin,
            remember: state.remember,
            signedInAt: now(),
            challenge: state.challenge,
            code,
          };
          return backTo(state, { goodfellow_sign_in: await (await sealer()).seal("grant", grant, GRANT_LIFETIME) });
        }
        let tokens: UserTokens | undefined;
        // Whether the return address is known to be the site's, so a problem may be said there.
        let checked = !installing;
        try {
          tokens = await userTokens(config, app, { code, redirectUri: `${url.origin}/github/callback` }, now());
          if (installing && state.repo) {
            // Only now can the site's settings say where it may go back to. Looked up only once GitHub has taken the
            // code, which works once, so a replayed link can't make the app ask GitHub again and again.
            try {
              await checkSite(state.purpose, state.repo, origin, new URL(state.return).pathname, true);
            } catch (error) {
              if (!(error instanceof Problem)) throw error;
              await revokeUserToken(config, app, tokens.access).catch(() => {});
              return page(error.problem, error.status);
            }
            checked = true;
          }
          const user = await signedInUser(tokens.access);
          if (state.repo) await checkAccess(state.purpose, state.repo, tokens.access);
          const grant: GrantData = {
            purpose: state.purpose,
            repo: state.repo,
            origin,
            remember: state.remember,
            signedInAt: now(),
            challenge: state.challenge,
            user,
          };
          await revokeUserToken(config, app, tokens.access);
          return backTo(state, { goodfellow_sign_in: await (await sealer()).seal("grant", grant, GRANT_LIFETIME) });
        } catch (error) {
          if (tokens) await revokeUserToken(config, app, tokens.access).catch(() => {});
          const problem: SignInProblem =
            error instanceof Problem
              ? error.problem
              : error instanceof GitHubError && error.status === 401
                ? "invalid"
                : "unavailable";
          return checked ? backTo(state, { goodfellow_sign_in_error: problem }) : page(problem);
        }
      }

      if (request.method !== "POST") return json({ problem: "bad-request" }, 404);
      const body = await readBody();

      if (path === "/github/session") {
        const grant = await (await sealer()).open<GrantData | SetupGrantData>("grant", body.grant);
        if (!grant || typeof body.verifier !== "string") throw new Problem("invalid", 401);
        if (grant.origin !== requestOrigin) throw new Problem("wrong-address", 403);
        if ((await challengeFor(body.verifier)) !== grant.challenge) throw new Problem("invalid", 401);
        if (grant.purpose === "setup" && "code" in grant) {
          // Only the setup page keeps the person's own token, sealed in its session, never in an address.
          const { challenge: _, code, ...rest } = grant;
          const tokens = await userTokens(
            config,
            appFor("setup"),
            { code, redirectUri: `${url.origin}/github/callback` },
            now(),
          ).catch((error: unknown) => {
            throw error instanceof GitHubError ? new Problem("invalid", 401) : error;
          });
          const session: SessionData = { ...rest, user: await signedInUser(tokens.access), tokens };
          return json({ session: await sealSession(session), user: publicUser(session.user) });
        }
        const { challenge: _, ...session } = grant as GrantData;
        return json(await issue(session, body.code));
      }

      if (path === "/github/token") return json(await issue(await openSession(body), body.code));

      if (path.startsWith("/github/setup/")) {
        return await setupRoute(path, body).catch((error: unknown) => {
          // The person's own token is revoked once the site is created, or GitHub may have revoked it: sign in again.
          const invalid = (failure: unknown) => failure instanceof GitHubError && failure.status === 401;
          if (invalid(error)) throw new Problem("invalid", 401);
          if (error instanceof AfterCreated && invalid(error.failure)) {
            throw new AfterCreated(error.created, new Problem("invalid", 401));
          }
          throw error;
        });
      }

      return json({ problem: "bad-request" }, 404);
    } catch (caught) {
      const created = caught instanceof AfterCreated ? { created: caught.created } : {};
      const error = caught instanceof AfterCreated ? caught.failure : caught;
      if (error instanceof Problem) return json({ problem: error.problem, ...error.extra, ...created }, error.status);
      // GitHub couldn't be reached, or answered in a way the worker doesn't expect. The answer says nothing more, but
      // the worker's logs say which request and what GitHub said, its message cut short: never a token or a body.
      log(
        error instanceof GitHubError
          ? `${url.pathname} stopped: ${error.request || "a request to GitHub"} answered ${error.status || "nothing"}${
              said(error) ? `: ${said(error)}` : ""
            }`
          : // Errors of the worker's own and its libraries', such as a key it can't read: never the key itself.
            `${url.pathname} stopped: ${error instanceof Error ? `${error.name}: ${error.message.slice(0, 200)}` : "an error"}`,
      );
      return json({ problem: "unavailable", ...created }, 502);
    }

    /** The setup page's requests, made with the person's own token, which its session holds for half an hour. */
    async function setupRoute(path: string, body: Record<string, unknown>): Promise<Response> {
      checkSetupOrigin(requestOrigin);
      const session = await openSession(body, "setup");
      const tokens = session.tokens;
      if (!tokens) throw new Problem("invalid", 401);
      // The session keeps its expiry: the person's token isn't kept any longer for being used.
      const renewed = body.session as string;
      const auth = { bearer: tokens.access };
      const app = appFor("setup");

      if (path === "/github/setup/owners") {
        const found = await userInstallations(tokens.access);
        const own = found.find((item) => item.account.login.toLowerCase() === session.user.login.toLowerCase());
        return json({
          session: renewed,
          user: publicUser(session.user),
          installUrl: installUrl(app),
          owners: [
            {
              path: session.user.login,
              name: session.user.name || session.user.login,
              kind: "personal",
              installed: Boolean(own),
            },
            ...found
              .filter((item) => item.account.type === "Organization")
              .map((item) => ({
                path: item.account.login,
                name: item.account.login,
                kind: "organization",
                installed: true,
              })),
          ],
        });
      }

      const owner = typeof body.owner === "string" ? body.owner : "";
      const name = typeof body.name === "string" ? body.name : "";
      if (!isRepositoryName(`${owner}/${name}`)) throw new Problem("name-invalid", 400);

      if (path === "/github/setup/available") {
        try {
          await github(config, `/repos/${repoPath(`${owner}/${name}`)}`, { auth });
          return json({ session: renewed, available: false });
        } catch (error) {
          // Only GitHub saying there's no such repository makes the name free: a 403 can be a repository the
          // person can't see, and the setup page takes a refused check as not knowing.
          if (error instanceof GitHubError && error.status === 404) return json({ session: renewed, available: true });
          throw error;
        }
      }

      if (path === "/github/setup/repository") {
        const installation = (await userInstallations(tokens.access)).find(
          (item) => item.account.login.toLowerCase() === owner.toLowerCase(),
        );
        if (!installation) throw new Problem("not-installed", 409, { installUrl: installUrl(app) });
        let repo: { id: number; full_name: string; html_url: string; default_branch: string };
        try {
          repo = await githubJson(
            config,
            owner.toLowerCase() === session.user.login.toLowerCase()
              ? "/user/repos"
              : `/orgs/${encodeURIComponent(owner)}/repos`,
            {
              method: "POST",
              auth,
              body: {
                name,
                private: body.private === true,
                description: typeof body.description === "string" ? body.description : undefined,
                // GitHub's API can't write files to an empty repository, so it starts with a README.
                auto_init: true,
              },
            },
          );
        } catch (error) {
          if (error instanceof GitHubError && error.status === 422) {
            const said = JSON.stringify(error.body);
            throw new Problem(/already exists/i.test(said) ? "name-taken" : "name-invalid", 422);
          }
          if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
            throw new Problem("not-allowed", 403);
          }
          throw error;
        }
        // The repository exists, which is all the person's own token was kept for, unless another one follows: it's
        // revoked once this answers, whether or not the rest works.
        try {
          if (installation.repository_selection === "selected") {
            await github(config, `/user/installations/${installation.id}/repositories/${repo.id}`, {
              method: "PUT",
              auth,
            });
          }
          const issued = await newRepositoryToken(await jwtFor(app), installation.id, repo.full_name);
          const editApp = apps.edit;
          const editInstalled = editApp ? (await installationFor(editApp, repo.full_name, true)) !== undefined : true;
          return json({
            session: renewed,
            repo: { full_name: repo.full_name, html_url: repo.html_url, default_branch: repo.default_branch },
            token: issued.token,
            expiresAt: issued.expiresAt,
            ...(!editInstalled && editApp && { editInstallUrl: installUrl(editApp) }),
          });
        } catch (error) {
          throw new AfterCreated(repo.full_name, error);
        } finally {
          if (body.more !== true) await revokeUserToken(config, app, tokens.access).catch(() => {});
        }
      }
      return json({ problem: "bad-request" }, 404);
    }
  }

  return { fetch: handle };
}
