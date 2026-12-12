import {
  type CommitAuthor,
  credentialStorage,
  GitApiError,
  type GitHost,
  hostAddress,
  hostSource,
  isPlainPath,
  isRepositoryName,
  pendingSignIn,
  type RedirectOptions,
  type ServerGit,
  type ServerGitOptions,
  SignInError,
  type StorageLike,
  withRateLimits,
} from "@goodfellow-cms/core";
import { type ApiOptions, githubJson, githubRequest, repoPath } from "./api.js";
import { GitHubBackend } from "./backend.js";
import { commentsTokenLink } from "./comments.js";
import { githubSetup } from "./setup.js";
import {
  type BrowserLocation,
  browserLocation,
  type IssuedToken,
  isLocalAddress,
  newVerifier,
  renewingToken,
  SignInService,
  signInProblem,
  signInReturn,
} from "./sign-in.js";

export { GitHubBackend } from "./backend.js";
export { githubPagesRecords } from "./pages.js";
export { type GitHubSetupOptions, githubSetup, githubSetupTokenLinks } from "./setup.js";
export type { BrowserLocation } from "./sign-in.js";

export interface GitHubOptions {
  /** The site's repository, as `owner/name`. */
  repo: string;
  /** The branch the live site is built from. Defaults to the repository's default branch. */
  branch?: string;
  /** For GitHub Enterprise. Defaults to `https://api.github.com`. */
  apiUrl?: string;
  /** For GitHub Enterprise. Defaults to `https://github.com`. */
  webUrl?: string;
  /**
   * The address of a sign-in worker, which lets editors sign in with GitHub
   * instead of pasting a token. Without one, editors sign in with a token.
   */
  signIn?: string | false;
  /**
   * The repository holds only the site's content (`content/` and
   * `public/media/`), and its code is in a repository of its own. The admin
   * panel then leaves adding blocks, which changes code, to a developer.
   */
  contentOnly?: boolean;
  /**
   * With `contentOnly`, the repository the site's code is kept in, as
   * `owner/name`, where its updates run: the Updates screen follows them.
   * Editors' tokens need to reach it too: a sign-in worker's app installed on it, or tokens made for both.
   */
  code?: string;
  /** For tests. */
  fetch?: typeof fetch;
  /** For tests. */
  storage?: { local?: StorageLike; session?: StorageLike };
  /** For tests. */
  location?: BrowserLocation;
}

/** What's saved for a signed-in editor: a token they pasted, or a session with the sign-in worker. */
type Saved = { type: "token"; token: string } | { type: "worker"; session: string };

/** A sign-in through the worker on its way: this tab's verifier, and what it's for. */
interface PendingRedirect {
  verifier: string;
  purpose: "edit" | "owner";
  remember: boolean;
}

/** Saved sign-ins to forget when they stop working: not when the worker can't be reached, which passes. */
function forgets(error: unknown): boolean {
  return error instanceof SignInError && error.problem !== "unavailable";
}

/**
 * Links to GitHub's token page with everything filled in except the
 * repository, which GitHub doesn't let links choose.
 */
export function githubTokenLinks(repo: string, webUrl = "https://github.com") {
  const [repoOwner = ""] = repo.split("/");
  const fineGrained = new URLSearchParams({
    name: "Goodfellow admin",
    description: `Edit ${repo} in its admin panel`,
    target_name: repoOwner,
    expires_in: "90",
    contents: "write",
    deployments: "read",
    // Which step of a failed rebuild failed, so the admin panel can explain it.
    actions: "read",
    // When Cloudflare Pages has built the site. Its check runs need a GitHub App's permission, which tokens can't have.
    statuses: "read",
  });
  const classic = new URLSearchParams({ scopes: "repo", description: `Goodfellow admin for ${repo}` });
  // Changing editors and GitHub Pages settings needs permissions signing in doesn't ask for, including
  // Administration, which can also delete the repository. So owners make a second token, used for one tab only.
  const owner = new URLSearchParams({
    name: "Goodfellow owner",
    description: `Manage the editors, domain, and updates of ${repo}`,
    target_name: repoOwner,
    // GitHub's shortest: the admin panel forgets the token when the tab closes anyway.
    expires_in: "1",
    administration: "write",
    pages: "write",
    // Running the site's update or a rebuild now, from the Updates screen.
    actions: "write",
    // When the site rebuilds overnight, which the site's workflow reads from a repository variable.
    actions_variables: "write",
  });
  return {
    fineGrained: `${webUrl}/settings/personal-access-tokens/new?${fineGrained}`,
    classic: `${webUrl}/settings/tokens/new?${classic}`,
    owner: `${webUrl}/settings/personal-access-tokens/new?${owner}`,
    comments: commentsTokenLink(webUrl, repo).url,
  };
}

/** Sign-in and storage for a site whose repository is on GitHub. */
export function github(options: GitHubOptions): GitHost {
  if (!isRepositoryName(options.repo)) {
    throw new Error(`github({ repo }) must look like "owner/name" (got "${options.repo}").`);
  }
  if (options.code !== undefined && !isRepositoryName(options.code)) {
    throw new Error(`github({ code }) must look like "owner/name" (got "${options.code}").`);
  }
  // The branch goes into GitHub's addresses, where `..` would reach another of them.
  if (options.branch !== undefined && !isPlainPath(options.branch)) {
    throw new Error(`github({ branch }) isn't a branch's name (got "${options.branch}").`);
  }
  // Tokens are sent to these, so only https:// addresses, with nothing that could send them elsewhere.
  const apiUrl = hostAddress(options.apiUrl ?? "https://api.github.com", "github({ apiUrl })");
  const webUrl = hostAddress(options.webUrl ?? "https://github.com", "github({ webUrl })");
  /** The code repository, where the content is in a repository of its own, read with `api`. */
  const codeRepository = (api: ApiOptions | undefined) =>
    options.contentOnly && options.code ? { code: { repo: options.code, webUrl, ...(api && { api }) } } : {};
  const links = githubTokenLinks(options.repo, webUrl);
  const storage = credentialStorage(`goodfellow:github:${options.repo}`, options.storage);
  const pending = credentialStorage(`goodfellow:github:pending:${options.repo}`, options.storage);
  // Many changes in a row, such as Claude's, can reach the host's limits: wait for them rather than fail.
  const fetcher: typeof fetch = withRateLimits(options.fetch ?? ((input, init) => globalThis.fetch(input, init)), {
    host: "GitHub",
  });
  const location = options.location ?? browserLocation();
  const signInUrl = options.signIn && hostAddress(options.signIn, "github({ signIn })");
  // Never on this computer: the worker doesn't give tokens there, and `goodfellow dev` doesn't need one.
  const service =
    signInUrl && location && !isLocalAddress(location.href()) ? new SignInService(signInUrl, fetcher) : undefined;

  /** The code repository to ask the worker for a token for, where the Updates screen follows it. */
  const codeName = () => (options.contentOnly ? options.code : undefined);

  function save(value: Saved, remember: boolean): void {
    // Tokens are saved on their own, as they were before sessions with the worker.
    storage.save(value.type === "token" ? value.token : JSON.stringify(value), remember);
  }

  function loadSaved(): Saved | undefined {
    const value = storage.load();
    if (!value) return undefined;
    try {
      const parsed = JSON.parse(value) as Saved;
      if (parsed.type === "worker" || parsed.type === "token") return parsed;
    } catch {
      // Saved before sign-in through the worker: the token on its own.
    }
    return { type: "token", token: value };
  }

  /**
   * Sends the browser to GitHub through the worker, which comes back to this
   * screen. With `install`, GitHub's install page installs Goodfellow first.
   */
  async function redirect(purpose: "edit" | "owner", remember: boolean, { install }: RedirectOptions = {}) {
    if (!service || !location) throw new SignInError("unavailable", "Signing in with GitHub isn't available here.");
    // Until Goodfellow is installed, there's nothing to check: the worker checks the address on the way back.
    if (!install) await service.check(options.repo, purpose);
    const { verifier, challenge } = await newVerifier();
    pending.save(JSON.stringify({ verifier, purpose, remember } satisfies PendingRedirect), false);
    location.assign(
      service.startUrl({ purpose, repo: options.repo, back: location.href(), challenge, remember, install }),
    );
  }

  /** Connects with a session from the worker, whose tokens renew themselves. */
  async function connectWorker(issued: IssuedToken, remember: boolean): Promise<GitHubBackend> {
    const worker = service as SignInService;
    const source = renewingToken(
      worker,
      issued,
      (renewed) => save({ type: "worker", session: renewed.session }, remember),
      options.code,
    );
    save({ type: "worker", session: issued.session }, remember);
    const api: ApiOptions = { apiUrl, token: source.token, fetch: fetcher };
    const repo = await githubJson<{ default_branch: string }>(api, `/repos/${repoPath(options.repo)}`);
    const { user } = issued;
    return new GitHubBackend({
      api,
      repo: options.repo,
      branch: options.branch ?? repo.default_branch,
      ...(options.contentOnly && { contentOnly: true }),
      ...codeRepository({ apiUrl, token: source.codeToken, fetch: fetcher }),
      user: { login: user.login, name: user.name, avatarUrl: user.avatarUrl },
      author: { name: user.name || user.login, email: user.email },
      onSignOut: () => {
        // The worker kept nothing, so forgetting the session is signing out; the tokens it gave stop working too,
        // and any a renewal brings later, which is never saved again.
        storage.clear();
        source.stop(revokeIssued);
      },
      ownerTokenLink: { url: links.owner, label: "owner.token.create" },
      commentsTokenLink: { url: links.comments, label: "comments.token.create" },
      ownerRedirect: (redirectOptions) => redirect("owner", false, redirectOptions),
    });
  }

  /** Revokes a token the worker gave, as signing out does. Never fails: signing out goes ahead regardless. */
  function revokeToken(token: string): void {
    void githubRequest({ apiUrl, token, fetch: fetcher }, "/installation/token", { method: "DELETE" }).catch(() => {});
  }

  /** Revokes the tokens the worker gave: the site's, and the code repository's. */
  function revokeIssued(issued: IssuedToken): void {
    revokeToken(issued.token);
    if (issued.code) revokeToken(issued.code.token);
  }

  /** Gives the backend an owner's sign-in that has just come back from GitHub. It's kept in memory only. */
  async function useOwner(backend: GitHubBackend, grant: string, verifier: string): Promise<void> {
    const worker = service as SignInService;
    try {
      const issued = await worker.session(grant, verifier, codeName());
      const source = renewingToken(worker, issued, () => {}, codeName());
      backend.useOwnerSignIn(source.token, () => source.stop(revokeIssued), codeName() ? source.codeToken : undefined);
    } catch (error) {
      backend.ownerSignInFailed(error);
    }
  }

  /** Finishes a sign-in through the worker if the page has just come back from it. */
  async function completeRedirect(): Promise<GitHubBackend | null | undefined> {
    if (!location) return undefined;
    const { grant, failed, cleaned } = signInReturn(location.href());
    if (!grant && !failed) return undefined;
    // Remove the sign-in's details from the address bar, staying on the screen it started from.
    location.replace(cleaned);
    const redirect = pendingSignIn<PendingRedirect>(pending, ["verifier", "purpose"]);
    pending.clear();
    if (!redirect || !service) {
      throw new SignInError("redirect-failed", "Signing in with GitHub didn't finish in this tab.");
    }
    if (redirect.purpose === "owner") {
      // The owner's sign-in is on top of the editor's own, which is restored as usual.
      const backend = await restoreSaved();
      if (!backend) throw new SignInError("redirect-failed", "Sign in again, then sign in as an owner.");
      if (failed) backend.ownerSignInFailed(signInProblem({ problem: failed }));
      else if (grant) await useOwner(backend, grant, redirect.verifier);
      return backend;
    }
    if (failed || !grant) throw signInProblem({ problem: failed });
    return connectWorker(await service.session(grant, redirect.verifier, codeName()), redirect.remember);
  }

  async function restoreSaved(): Promise<GitHubBackend | null> {
    const saved = loadSaved();
    if (!saved) return null;
    try {
      if (saved.type === "token") return await connect(saved.token);
      if (!service) {
        storage.clear();
        return null;
      }
      return await connectWorker(await service.token(saved.session, codeName()), storage.remembered());
    } catch (error) {
      if (forgets(error)) storage.clear();
      throw error;
    }
  }

  async function connect(token: string): Promise<GitHubBackend> {
    const api: ApiOptions = { apiUrl, token, fetch: fetcher };
    const user = await githubJson<{ login: string; name?: string | null; avatar_url?: string }>(api, "/user");
    let repo: { default_branch: string; permissions?: { push?: boolean } };
    try {
      repo = await githubJson(api, `/repos/${repoPath(options.repo)}`);
    } catch (error) {
      if (error instanceof GitApiError && (error.status === 404 || error.status === 403)) {
        throw new SignInError("no-access", `The GitHub account ${user.login} can't see ${options.repo}.`);
      }
      throw error;
    }
    if (repo.permissions?.push === false) {
      throw new SignInError(
        "cant-publish",
        `The GitHub account ${user.login} can see ${options.repo} but can't publish to it.`,
      );
    }
    return new GitHubBackend({
      api,
      repo: options.repo,
      branch: options.branch ?? repo.default_branch,
      ...(options.contentOnly && { contentOnly: true }),
      // A token someone made themselves may reach the code repository too; the Updates screen says if it doesn't.
      ...codeRepository(api),
      user: { login: user.login, name: user.name ?? undefined, avatarUrl: user.avatar_url },
      onSignOut: () => storage.clear(),
      ownerTokenLink: { url: links.owner, label: "owner.token.create" },
      commentsTokenLink: { url: links.comments, label: "comments.token.create" },
      ...(service && {
        ownerRedirect: (redirectOptions?: RedirectOptions) => redirect("owner", false, redirectOptions),
      }),
    });
  }

  /** The repository through a token of the site's own, on a full-stack site's server. */
  function server({ token }: ServerGitOptions): ServerGit {
    // A token that renews itself is asked for a new one where GitHub refuses it (`githubRequest()`'s retry).
    const api: ApiOptions = { apiUrl, token, fetch: fetcher };
    let branch: Promise<string> | undefined;
    const liveBranch = () => {
      branch ??= options.branch
        ? Promise.resolve(options.branch)
        : githubJson<{ default_branch: string }>(api, `/repos/${repoPath(options.repo)}`).then(
            (repo) => repo.default_branch,
          );
      // Asked again next time if GitHub couldn't be reached.
      branch.catch(() => {
        branch = undefined;
      });
      return branch;
    };
    const backend = async (revision?: string, author?: CommitAuthor) =>
      new GitHubBackend({
        api,
        repo: options.repo,
        branch: await liveBranch(),
        ...(options.contentOnly && { contentOnly: true }),
        user: { login: author?.name ?? options.repo, ...(author && { name: author.name }) },
        onSignOut: () => {},
        ownerTokenLink: { url: links.owner, label: "owner.token.create" },
        commentsTokenLink: { url: links.comments, label: "comments.token.create" },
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
    name: "GitHub",
    forget() {
      storage.close();
      pending.close();
    },
    source: hostSource("@goodfellow-cms/github", "github", options, ["fetch", "storage", "location"]),
    canRedirect: service !== undefined,
    // With a token only: the sign-in worker sends setup sign-ins back to the setup page alone.
    setup: () =>
      githubSetup({
        ...(options.apiUrl && { apiUrl: options.apiUrl }),
        ...(options.webUrl && { webUrl: options.webUrl }),
        ...(options.fetch && { fetch: options.fetch }),
        ...(options.storage && { storage: options.storage }),
        ...(options.location && { location: options.location }),
        signIn: false,
      }),
    tokenLinks: [
      { url: links.fineGrained, label: "signIn.token.create" },
      { url: links.classic, label: "signIn.token.createBroad", hint: "signIn.token.createBroadHint" },
    ],
    async restore() {
      const redirected = await completeRedirect();
      if (redirected !== undefined) return redirected;
      return restoreSaved();
    },
    async signInWithToken(token, remember) {
      const trimmed = token.trim();
      if (!trimmed) throw new SignInError("invalid", "Paste a token to sign in.");
      const backend = await connect(trimmed);
      save({ type: "token", token: trimmed }, remember);
      return backend;
    },
    startRedirect(remember, redirectOptions) {
      return redirect("edit", remember, redirectOptions);
    },
    server,
  };
}
