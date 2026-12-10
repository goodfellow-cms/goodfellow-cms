import {
  type CommitAuthor,
  credentialStorage,
  GitApiError,
  type GitHost,
  hostAddress,
  hostSource,
  isPlainPath,
  pendingSignIn,
  type ServerGit,
  type ServerGitOptions,
  SignInError,
  type StorageLike,
  withRateLimits,
} from "@goodfellow-cms/core";
import { type ApiOptions, gitlabJson } from "./api.js";
import { GitLabBackend } from "./backend.js";
import { codeChallenge, type OAuthTokens, randomString, redirectUri, type TokenResponse, toTokens } from "./oauth.js";
import { gitlabSetup } from "./setup.js";

export { GitLabBackend } from "./backend.js";
export { redirectUri } from "./oauth.js";
export { gitlabPagesRecords } from "./pages.js";
export { type GitLabSetupOptions, gitlabSetup } from "./setup.js";

/** The page's address and how to change it. Replaceable in tests. */
export interface BrowserLocation {
  href(): string;
  /** Navigates away, for example to GitLab's sign-in page. */
  assign(url: string): void;
  /** Changes the address without reloading, for example to remove `?code=…` after signing in. */
  replace(url: string): void;
}

export interface GitLabOptions {
  /** The site's project path, such as `group/site` or `group/subgroup/site`. */
  project: string;
  /** The branch the live site is built from. Defaults to the project's default branch. */
  branch?: string;
  /** For self-managed GitLab. Defaults to `https://gitlab.com`. */
  url?: string;
  /**
   * The Application ID of an OAuth application registered for the site (not
   * confidential, scope `api`, redirect URI `https://your-site/admin/`). Enables
   * one-click "Sign in with GitLab". Without it, people sign in with a token.
   */
  clientId?: string;
  /**
   * The project holds only the site's content (`content/` and
   * `public/media/`), and its code is in a project of its own. The admin
   * panel then leaves adding blocks, which changes code, to a developer.
   */
  contentOnly?: boolean;
  /**
   * With `contentOnly`, the project the site's code is kept in, where its
   * updates run: the Updates screen follows them, for people who can see it.
   */
  code?: string;
  /** For tests. */
  fetch?: typeof fetch;
  /** For tests. */
  storage?: { local?: StorageLike; session?: StorageLike };
  /** For tests. */
  location?: BrowserLocation;
}

type Credentials = { type: "token"; token: string } | OAuthTokens;

interface PendingRedirect {
  state: string;
  verifier: string;
  remember: boolean;
  /** The admin screen to return to. */
  hash: string;
}

const MIN_ACCESS_LEVEL_TO_PUBLISH = 30; // Developer

function browserLocation(): BrowserLocation {
  return {
    href: () => window.location.href,
    assign: (url) => window.location.assign(url),
    replace: (url) => window.history.replaceState(window.history.state, "", url),
  };
}

/** Sign-in and storage for a site whose repository is on GitLab. */
export function gitlab(options: GitLabOptions): GitHost {
  // The project and branch go into GitLab's addresses, where `..` would reach another of them.
  for (const [what, value] of [
    ["project", options.project],
    ["code project", options.code],
    ["branch", options.branch],
  ] as const) {
    if (value !== undefined && !isPlainPath(value)) throw new Error(`That isn't a GitLab ${what}: ${value}`);
  }
  // Tokens are sent here, so only an https:// address, with nothing that could send them elsewhere.
  const webUrl = hostAddress(options.url ?? "https://gitlab.com", "gitlab({ url })");
  const apiUrl = `${webUrl}/api/v4`;
  // Many changes in a row, such as Claude's, can reach the host's limits: wait for them rather than fail.
  const fetcher: typeof fetch = withRateLimits(options.fetch ?? ((input, init) => globalThis.fetch(input, init)), {
    host: "GitLab",
  });
  const storage = credentialStorage(`goodfellow:gitlab:${webUrl}:${options.project}`, options.storage);
  const pending = credentialStorage(`goodfellow:gitlab:pending:${options.project}`, options.storage);
  const location = () => options.location ?? browserLocation();

  async function requestTokens(params: Record<string, string>): Promise<TokenResponse> {
    const response = await fetcher(`${webUrl}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    });
    if (!response.ok) throw new SignInError("invalid", `GitLab didn't accept the sign-in (${response.status}).`);
    return (await response.json()) as TokenResponse;
  }

  async function connect(initial: Credentials, remember: boolean): Promise<GitLabBackend> {
    let credentials = initial;
    // GitLab gives a new refresh token each time and refuses the old one, so requests that need a new
    // access token at once (the backend reads several folders together) share one renewal.
    // So do tabs: each keeps its tokens in memory, so one that renews reads the stored sign-in first, and again where
    // GitLab refuses its refresh token, in case another tab has renewed it, and tabs take turns where the browser can
    // say so (Web Locks). Only a remembered sign-in is shared this way, in localStorage: one kept for the session is
    // each tab's own (sessionStorage), so a tab copied from another signs in again once the other renews. Handing
    // tokens between tabs some other way (BroadcastChannel) would hand them to every page at the admin panel's origin.
    let renewing: Promise<string> | undefined;
    /** Set once the person signs out: no tokens are given or kept after that, even ones a renewal brings later. */
    let signedOut = false;
    /** Ends a sign-in at GitLab, with its refresh token, which ends its access token too. Best effort. */
    const revoke = (refresh: string) => {
      if (!options.clientId) return;
      void fetcher(`${webUrl}/oauth/revoke`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: options.clientId, token: refresh, token_type_hint: "refresh_token" }),
      }).catch(() => {});
    };
    /** The tokens another tab saved for this same sign-in since this one last had them. */
    const savedNewer = (current: OAuthTokens): OAuthTokens | undefined => {
      try {
        const stored = JSON.parse(storage.load() ?? "null") as Credentials | null;
        return stored?.type === "oauth" && stored.verifier === current.verifier && stored.refresh !== current.refresh
          ? stored
          : undefined;
      } catch {
        return undefined;
      }
    };
    const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
      const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
      return locks
        ? (locks.request(`goodfellow:gitlab:renew:${webUrl}:${options.project}`, work) as Promise<T>)
        : work();
    };
    const renew = (current: OAuthTokens) =>
      (renewing ??= inTurn(async () => {
        const newer = savedNewer(current);
        if (newer) {
          credentials = newer;
          if (newer.expiresAt - 60_000 >= Date.now() && newer.access !== current.access) return newer.access;
        }
        const using = newer ?? current;
        let response: TokenResponse;
        try {
          response = await requestTokens({
            client_id: options.clientId ?? "",
            refresh_token: using.refresh,
            grant_type: "refresh_token",
            redirect_uri: redirectUri(location().href()),
            code_verifier: using.verifier,
          });
        } catch (error) {
          const renewedElsewhere = error instanceof SignInError ? savedNewer(using) : undefined;
          if (!renewedElsewhere) throw error;
          credentials = renewedElsewhere;
          return renewedElsewhere.access;
        }
        // Signed out while GitLab was answering: the tokens it gave are ended, never kept.
        if (signedOut) {
          if (response.refresh_token) revoke(response.refresh_token);
          throw new SignInError("invalid", "Signed out.");
        }
        credentials = toTokens(response, using.verifier);
        storage.save(JSON.stringify(credentials), remember);
        return credentials.access;
      }).finally(() => {
        renewing = undefined;
      }));
    const current: ApiOptions["token"] = async ({ refresh, stale } = {}) => {
      if (credentials.type === "token") return credentials.token;
      if (renewing) return renewing;
      // Another request renewed it since this one was sent with the token GitLab refused.
      if (refresh && stale !== undefined && stale !== credentials.access) return credentials.access;
      if (refresh || credentials.expiresAt - 60_000 < Date.now()) return renew(credentials);
      return credentials.access;
    };
    const token: ApiOptions["token"] = async (asked) => {
      if (signedOut) throw new SignInError("invalid", "Signed out.");
      const access = await current(asked);
      // Signed out while waiting, as for another tab's renewal: whatever it brought isn't sent anywhere.
      if (signedOut) throw new SignInError("invalid", "Signed out.");
      return access;
    };
    const api: ApiOptions = { apiUrl, token, canRefresh: credentials.type === "oauth", fetch: fetcher };

    const user = await gitlabJson<{ username: string; name?: string; avatar_url?: string }>(api, "/user");
    let project: {
      default_branch: string;
      permissions?: {
        project_access?: { access_level: number } | null;
        group_access?: { access_level: number } | null;
      };
    };
    try {
      project = await gitlabJson(api, `/projects/${encodeURIComponent(options.project)}`);
    } catch (error) {
      if (error instanceof GitApiError && (error.status === 404 || error.status === 403)) {
        throw new SignInError("no-access", `The GitLab account ${user.username} can't see ${options.project}.`);
      }
      throw error;
    }
    const access = Math.max(
      project.permissions?.project_access?.access_level ?? 0,
      project.permissions?.group_access?.access_level ?? 0,
    );
    if (access < MIN_ACCESS_LEVEL_TO_PUBLISH) {
      throw new SignInError(
        "cant-publish",
        `The GitLab account ${user.username} can see ${options.project} but can't publish to it.`,
      );
    }
    // Another tab may have renewed this sign-in while the checks above ran: keep its newer tokens, since GitLab has
    // ended the refresh token this one started with.
    if (credentials.type === "oauth") credentials = savedNewer(credentials) ?? credentials;
    storage.save(JSON.stringify(credentials), remember);
    return new GitLabBackend({
      api,
      project: options.project,
      branch: options.branch ?? project.default_branch,
      ...(options.contentOnly && { contentOnly: true }),
      ...(options.contentOnly && options.code && { code: { project: options.code, webUrl } }),
      user: { login: user.username, name: user.name, avatarUrl: user.avatar_url },
      onSignOut: () => {
        signedOut = true;
        // Another tab may have renewed this sign-in since this one last had its tokens: that tab's newest refresh
        // token is ended too, so its next renewal fails rather than saving the sign-in again.
        const newer = credentials.type === "oauth" ? savedNewer(credentials) : undefined;
        storage.clear();
        // GitLab ends the access token with the refresh token it came with, so neither works once the person has
        // signed out, wherever a copy was kept, as long as GitLab can be reached: signing out never waits for it.
        if (credentials.type === "oauth") revoke(credentials.refresh);
        if (newer) revoke(newer.refresh);
      },
    });
  }

  /** Finishes a redirect sign-in if the page has just come back from GitLab. */
  async function completeRedirect(): Promise<GitLabBackend | null> {
    const url = new URL(location().href());
    const code = url.searchParams.get("code");
    const returnedState = url.searchParams.get("state");
    const error = url.searchParams.get("error");
    if (!code && !error) return null;
    // Remove the sign-in details from the address bar first, even where this tab didn't start the
    // sign-in, and return to the screen sign-in started from.
    for (const key of ["code", "state", "error", "error_description"]) url.searchParams.delete(key);
    const redirect = pendingSignIn<PendingRedirect>(pending, ["state", "verifier", "hash"]);
    if (redirect) url.hash = redirect.hash;
    location().replace(url.toString());
    if (!redirect) return null;
    pending.clear();

    // The state must match, so another site can't complete a sign-in it started.
    if (error || !code || returnedState !== redirect.state) {
      throw new SignInError("redirect-failed", "Signing in with GitLab was cancelled or didn't finish.");
    }
    const tokens = await requestTokens({
      client_id: options.clientId ?? "",
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri(url.toString()),
      code_verifier: redirect.verifier,
    });
    return connect(toTokens(tokens, redirect.verifier), redirect.remember);
  }

  /** The project through a token of the site's own, such as a project access token, on a full-stack site's server. */
  function server({ token }: ServerGitOptions): ServerGit {
    const api: ApiOptions = {
      apiUrl,
      // A token that renews itself is asked for a new one where GitLab refuses it (`gitlabRequest()`'s retry).
      token: async ({ refresh } = {}) => (typeof token === "string" ? token : token(refresh ? { refresh } : undefined)),
      canRefresh: typeof token !== "string",
      fetch: fetcher,
    };
    let branch: Promise<string> | undefined;
    const liveBranch = () => {
      branch ??= options.branch
        ? Promise.resolve(options.branch)
        : gitlabJson<{ default_branch: string }>(api, `/projects/${encodeURIComponent(options.project)}`).then(
            (project) => project.default_branch,
          );
      // Asked again next time if GitLab couldn't be reached.
      branch.catch(() => {
        branch = undefined;
      });
      return branch;
    };
    const backend = async (revision?: string, author?: CommitAuthor) =>
      new GitLabBackend({
        api,
        project: options.project,
        branch: await liveBranch(),
        ...(options.contentOnly && { contentOnly: true }),
        user: { login: author?.name ?? options.project, ...(author && { name: author.name }) },
        onSignOut: () => {},
        ...(revision && { revision }),
        ...(author && { author }),
      });
    return {
      ...(options.contentOnly && { contentOnly: true }),
      async revision() {
        return (await backend()).revision();
      },
      at: backend,
    };
  }

  return {
    name: "GitLab",
    forget() {
      storage.clear();
      pending.clear();
    },
    source: hostSource("@goodfellow-cms/gitlab", "gitlab", options, ["fetch", "storage", "location"]),
    canRedirect: Boolean(options.clientId),
    // With a token only, so its sign-in never meets the admin panel's own coming back from GitLab.
    setup: () =>
      gitlabSetup({
        ...(options.url && { url: options.url }),
        ...(options.fetch && { fetch: options.fetch }),
        ...(options.storage && { storage: options.storage }),
        ...(options.location && { location: options.location }),
      }),
    redirectAddressesListed: Boolean(options.clientId),
    tokenLinks: [
      {
        url: `${webUrl}/-/user_settings/personal_access_tokens?${new URLSearchParams({ name: "Goodfellow admin", scopes: "api" })}`,
        label: "signIn.token.create",
      },
    ],
    async restore() {
      const redirected = await completeRedirect();
      if (redirected) return redirected;
      const saved = storage.load();
      if (!saved) return null;
      try {
        return await connect(JSON.parse(saved) as Credentials, storage.remembered());
      } catch (error) {
        if (error instanceof SignInError) storage.clear();
        throw error;
      }
    },
    async signInWithToken(token, remember) {
      const trimmed = token.trim();
      if (!trimmed) throw new SignInError("invalid", "Paste a token to sign in.");
      return connect({ type: "token", token: trimmed }, remember);
    },
    async startRedirect(remember) {
      if (!options.clientId) throw new Error("gitlab({ clientId }) is needed to sign in with GitLab.");
      const verifier = randomString(48);
      const state = randomString(16);
      const here = new URL(location().href());
      const redirect: PendingRedirect = { state, verifier, remember, hash: here.hash };
      pending.save(JSON.stringify(redirect), false);
      const query = new URLSearchParams({
        client_id: options.clientId,
        redirect_uri: redirectUri(here.toString()),
        response_type: "code",
        state,
        scope: "api",
        code_challenge: await codeChallenge(verifier),
        code_challenge_method: "S256",
      });
      location().assign(`${webUrl}/oauth/authorize?${query}`);
    },
    server,
  };
}
