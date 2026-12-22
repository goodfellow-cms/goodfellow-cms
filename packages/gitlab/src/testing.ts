/**
 * A fake of the parts of GitLab's API that `@goodfellow-cms/gitlab` uses, backed by
 * an in-memory repository, including OAuth with PKCE. For tests only.
 */
import { decodeBase64, type FileChange } from "@goodfellow-cms/core";
import { FakeRepo, fakeFileBytes } from "@goodfellow-cms/core/testing";

export interface FakeGitLabUser {
  username: string;
  name?: string;
  /** GitLab access level: 30 is Developer, 40 Maintainer. Defaults to 40. */
  accessLevel?: number;
}

export interface FakeGitLabOptions {
  project: string;
  url?: string;
  files?: Record<string, string>;
  /** Personal access tokens and their users. */
  tokens?: Record<string, FakeGitLabUser>;
  /** The OAuth application's ID, and the user who signs in through it. */
  oauth?: { clientId: string; user: FakeGitLabUser; expiresIn?: number };
  /** Simulates a GitLab Pages pipeline that succeeds after being checked this many times. Off by default. */
  deployAfterChecks?: number;
  /** The job each published commit's pipeline runs: `pages` by default. */
  deployJob?: string;
  /**
   * Has `deployJob` report as a host outside GitLab does, such as Cloudflare
   * Pages: a commit status with no pipeline the project lists.
   */
  external?: boolean;
  /** A paid plan, whose merge requests take several reviewers; the free plan takes one. */
  premium?: boolean;
  /** The job the update runs in, which `addUpdateRun()` logs: `pages` by default, as in the starters, or a code project's `update`. */
  updateJob?: string;
  /** Groups the users belong to, which new projects can be created in. */
  groups?: string[];
  /** Publishes the site with GitLab Pages. Off by default. */
  pages?: { uniqueDomain?: boolean };
  /** Domains another GitLab Pages site already uses. */
  takenDomains?: string[];
  /** What connecting created projects GitLab refuses, as a plan or a sign-in might: job token allowlists, job token pushes, or pipeline schedules. */
  refuseConnections?: Array<"allowlist" | "push" | "schedule">;
  /** Other GitLab accounts that exist, which can be added to the project. Every token's user exists and is a member. */
  accounts?: string[];
  /** Who can see the project. Private by default. */
  visibility?: "public" | "internal" | "private";
  /**
   * Answers plugins' tasks, as the site's `plugin-task` job would: given each
   * pipeline's task variables, it gives the text the job leaves as its
   * artifact, or nothing for a job that fails. Without it, task pipelines fail.
   */
  tasks?: (variables: Record<string, string>) => string | undefined | Promise<string | undefined>;
  /** GitLab before 15.6, which can't change a protected branch's access levels, only remove and add it. */
  noProtectionChanges?: boolean;
}

/** A pipeline schedule, such as the nightly one or one the admin panel adds for a scheduled change. */
export interface FakeSchedule {
  id: number;
  ref: string;
  cron: string;
  cronTimezone?: string;
  description?: string;
  active: boolean;
  /** Who added it, who alone (with Maintainers) can change it. */
  owner?: string;
  variables?: Record<string, string>;
}

/** A member of the site's project. */
export interface FakeMember {
  id: number;
  username: string;
  name?: string;
  accessLevel: number;
  /** A member through a group rather than the project itself. */
  inherited?: boolean;
}

/** A custom domain added to the site's GitLab Pages. */
export interface FakePagesDomain {
  verified: boolean;
  verificationCode: string;
  /** Whether Let's Encrypt has issued the certificate. */
  certificate: boolean;
}

/** The site's GitLab Pages settings, which tests can change. */
export interface FakeGitLabPages {
  uniqueDomain: boolean;
  forceHttps: boolean;
  primaryDomain: string | null;
  domains: Map<string, FakePagesDomain>;
  /** Domains whose TXT record GitLab would find, so verifying them works. */
  dnsReady: Set<string>;
}

/** A project created through the fake's API, as the setup page creates them. */
export interface FakeCreatedProject {
  id: number;
  path: string;
  visibility: string;
  description?: string;
  pagesAccessLevel?: string;
  repo: FakeRepo;
  /** The projects whose job tokens may reach this one (its job token allowlist), by id. */
  jobTokenAllowlist: number[];
  /** Whether its pipelines' job tokens may push to it. */
  jobTokenPush: boolean;
  /** Its deploy keys, and whether its main branch lets each push. */
  deployKeys: Array<{ id: number; title: string; key: string; can_push: boolean; mayPush: boolean }>;
  /** Its CI/CD variables, by name and environment scope (`GOODFELLOW_DEPLOY_KEY goodfellow-publish`). */
  variables: Map<string, { value: string; masked: boolean; protected: boolean; environment_scope: string }>;
  /** Whether its main branch is protected. */
  protectedMain: boolean;
  schedules: Array<{ description: string; ref: string; cron: string; active: boolean }>;
  /** Domains of its own its Pages were given. */
  pagesDomains: string[];
}

/** Whether two versions of a file are the same, either missing. */
function sameFile(a: string | Uint8Array | undefined, b: string | Uint8Array | undefined): boolean {
  if (typeof a === "string" || typeof b === "string" || a === undefined || b === undefined) return a === b;
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function sha256Base64Url(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** One page of a list, as GitLab answers with `per_page` and `page`. */
function onePage<T>(url: URL, items: T[]): T[] {
  const perPage = Number(url.searchParams.get("per_page") ?? 20);
  const page = Number(url.searchParams.get("page") ?? 1);
  return items.slice((page - 1) * perPage, page * perPage);
}

export function fakeGitLab(options: FakeGitLabOptions) {
  const webUrl = options.url ?? "https://gitlab.com";
  const repo = new FakeRepo(options.files);
  /** Who each commit that named its author did name, by commit. */
  const commitAuthors = new Map<string, { name: string; email: string }>();
  const tokens = new Map<string, FakeGitLabUser>(
    Object.entries(options.tokens ?? { "test-token": { username: "editor", name: "Test Editor" } }),
  );
  let nextUserId = 1;
  /** Every GitLab account, by username, with its id. */
  const accounts = new Map<string, number>();
  for (const name of [
    ...[...tokens.values(), ...(options.oauth ? [options.oauth.user] : [])].map((user) => user.username),
    ...(options.accounts ?? []),
  ]) {
    if (!accounts.has(name)) accounts.set(name, nextUserId++);
  }
  const members = new Map<number, FakeMember>();
  for (const user of [...tokens.values(), ...(options.oauth ? [options.oauth.user] : [])]) {
    const id = accounts.get(user.username) ?? 0;
    members.set(id, { id, username: user.username, name: user.name, accessLevel: user.accessLevel ?? 40 });
  }
  const invitations = new Map<string, number>();
  /** Protected branches and who may push to them: GitLab protects the default branch for Maintainers. */
  const protectedBranches = new Map<
    string,
    { push: number; merge: number; forcePush: boolean; deployKeys?: number[]; users?: number[] }
  >([[repo.defaultBranch, { push: 40, merge: 40, forcePush: false }]]);
  /** Protected tags and who may create them: none, as GitLab has it. */
  const protectedTags = new Map<string, number>();
  /** Each change to a protected branch, in order: `DELETE main`, `POST main`, `PATCH main`. */
  const protectionChanges: string[] = [];

  /** The project's members and invitations, and its protected branches. */
  async function handleMembers(request: Request, url: URL, rest: string, accessLevel: number) {
    const forbidden = () => json({ message: "403 Forbidden" }, 403);
    const list = (items: unknown[]) => {
      const perPage = Number(url.searchParams.get("per_page") ?? 20);
      const page = Number(url.searchParams.get("page") ?? 1);
      return json(items.slice((page - 1) * perPage, page * perPage));
    };
    const shown = (member: FakeMember) => ({
      id: member.id,
      username: member.username,
      name: member.name ?? member.username,
      avatar_url: `https://avatars.example/${member.username}`,
      access_level: member.accessLevel,
    });
    if (rest === "/members/all" && request.method === "GET") return list([...members.values()].map(shown));
    if (rest === "/members" && request.method === "GET") {
      return list([...members.values()].filter((member) => !member.inherited).map(shown));
    }
    if (rest === "/members" && request.method === "POST") {
      if (accessLevel < 40) return forbidden();
      const body = (await request.json()) as { user_id: number; access_level: number };
      const username = [...accounts].find(([, id]) => id === body.user_id)?.[0];
      if (!username) return json({ message: "404 User Not Found" }, 404);
      if (members.has(body.user_id)) return json({ message: "Member already exists" }, 409);
      members.set(body.user_id, { id: body.user_id, username, accessLevel: body.access_level });
      return json(shown(members.get(body.user_id) as FakeMember), 201);
    }
    const member = rest.match(/^\/members\/(\d+)$/);
    if (member) {
      if (accessLevel < 40) return forbidden();
      const found = members.get(Number(member[1]));
      if (!found || found.inherited) return json({ message: "404 Member Not Found" }, 404);
      if (request.method === "DELETE") {
        members.delete(found.id);
        return new Response(null, { status: 204 });
      }
      if (request.method === "PUT") {
        found.accessLevel = ((await request.json()) as { access_level: number }).access_level;
        return json(shown(found));
      }
    }
    if (rest === "/invitations") {
      if (accessLevel < 40) return forbidden();
      if (request.method === "GET") {
        return list([...invitations].map(([email, level]) => ({ invite_email: email, access_level: level })));
      }
      if (request.method === "POST") {
        const body = (await request.json()) as { email: string; access_level: number };
        if (invitations.has(body.email)) {
          return json({ status: "error", message: { [body.email]: "Invite email has already been taken" } }, 201);
        }
        invitations.set(body.email, body.access_level);
        return json({ status: "success" }, 201);
      }
    }
    const invitation = rest.match(/^\/invitations\/([^/]+)$/);
    if (invitation) {
      if (accessLevel < 40) return forbidden();
      const email = decodeURIComponent(invitation[1] ?? "");
      if (!invitations.has(email)) return json({ message: "404 Not Found" }, 404);
      if (request.method === "DELETE") {
        invitations.delete(email);
        return new Response(null, { status: 204 });
      }
      if (request.method === "PUT") {
        invitations.set(email, ((await request.json()) as { access_level: number }).access_level);
        return json({ invite_email: email });
      }
    }
    // The free plan's one level of each, with ids as GitLab gives them, and the deploy keys that may push.
    const shownProtection = (
      name: string,
      branch: { push: number; merge: number; forcePush: boolean; deployKeys?: number[]; users?: number[] },
    ) => ({
      name,
      push_access_levels: [
        { id: 1, access_level: branch.push, deploy_key_id: null },
        ...(branch.deployKeys ?? []).map((key) => ({ id: 100 + key, access_level: 40, deploy_key_id: key })),
        // Paid plans let people through by name, whatever their role.
        ...(branch.users ?? []).map((user) => ({ id: 500 + user, access_level: 40, user_id: user })),
      ],
      merge_access_levels: [{ id: 2, access_level: branch.merge }],
      allow_force_push: branch.forcePush,
    });
    if ((rest === "/protected_branches" || rest === "/protected_tags") && request.method === "GET") {
      const query = new URL(request.url).searchParams;
      const size = Number(query.get("per_page") ?? 20);
      const page = Number(query.get("page") ?? 1);
      const all =
        rest === "/protected_tags"
          ? [...protectedTags].map(([name, create]) => ({
              name,
              create_access_levels: [{ id: 1, access_level: create }],
            }))
          : [...protectedBranches].map(([name, branch]) => shownProtection(name, branch));
      return json(all.slice((page - 1) * size, page * size));
    }
    const protection = rest.match(/^\/protected_branches\/([^/]+)$/);
    if (protection) {
      const name = decodeURIComponent(protection[1] ?? "");
      const found = protectedBranches.get(name);
      if (!found) return json({ message: "404 Not found" }, 404);
      if (request.method === "GET") return json(shownProtection(name, found));
      if (request.method === "DELETE") {
        if (accessLevel < 40) return forbidden();
        protectedBranches.delete(name);
        protectionChanges.push(`DELETE ${name}`);
        return new Response(null, { status: 204 });
      }
      if (request.method === "PATCH" && !options.noProtectionChanges) {
        if (accessLevel < 40) return forbidden();
        type Level = { id?: number; access_level?: number; deploy_key_id?: number; _destroy?: boolean };
        const body = (await request.json()) as {
          allowed_to_push?: Level[];
          allowed_to_merge?: Level[];
          allow_force_push?: boolean;
        };
        // As on the free plan: each kind keeps one level, so the old one must go as the new one comes.
        const levelFrom = (levels: Level[] | undefined, id: number, now: number) => {
          if (!levels) return now;
          const kept = levels.some((level) => level.id === id && level._destroy) ? [] : [now];
          const added = levels.flatMap((level) => (level.access_level === undefined ? [] : [level.access_level]));
          return kept.length + added.length === 1 ? (kept[0] ?? added[0] ?? now) : undefined;
        };
        const push = levelFrom(body.allowed_to_push, 1, found.push);
        const merge = levelFrom(body.allowed_to_merge, 2, found.merge);
        if (push === undefined || merge === undefined) return json({ message: "Only one access level allowed" }, 422);
        const destroyed = (body.allowed_to_push ?? []).flatMap((level) => (level._destroy ? [level.id] : []));
        const deployKeys = [
          ...(found.deployKeys ?? []).filter((key) => !destroyed.includes(100 + key)),
          ...(body.allowed_to_push ?? []).flatMap((level) =>
            level.deploy_key_id !== undefined && updateSettings.deployKeys.some((key) => key.id === level.deploy_key_id)
              ? [level.deploy_key_id]
              : [],
          ),
        ];
        const changed = {
          push,
          merge,
          forcePush: body.allow_force_push ?? found.forcePush,
          ...(deployKeys.length > 0 && { deployKeys }),
          ...(found.users && { users: found.users }),
        };
        protectedBranches.set(name, changed);
        protectionChanges.push(`PATCH ${name}`);
        return json(shownProtection(name, changed));
      }
    }
    if (rest === "/protected_branches" && request.method === "POST") {
      if (accessLevel < 40) return forbidden();
      const body = (await request.json()) as {
        name: string;
        push_access_level?: number;
        merge_access_level?: number;
        allow_force_push?: boolean;
        allowed_to_push?: Array<{ deploy_key_id?: number }>;
      };
      if (protectedBranches.has(body.name)) return json({ message: "Protected branch already exists" }, 409);
      protectionChanges.push(`POST ${body.name}`);
      // Deploy keys the project has, as GitLab 18.10 and later allow on the free plan.
      const deployKeys = (body.allowed_to_push ?? []).flatMap((level) =>
        level.deploy_key_id !== undefined && updateSettings.deployKeys.some((key) => key.id === level.deploy_key_id)
          ? [level.deploy_key_id]
          : [],
      );
      protectedBranches.set(body.name, {
        push: body.push_access_level ?? 40,
        merge: body.merge_access_level ?? 40,
        forcePush: body.allow_force_push ?? false,
        ...(deployKeys.length > 0 && { deployKeys }),
      });
      return json({ name: body.name }, 201);
    }
    return undefined;
  }
  const codes = new Map<string, { challenge: string; redirectUri: string }>();
  const refreshTokens = new Map<string, FakeGitLabUser>();
  /**
   * The sign-in each token belongs to, through every renewal: revoking its current refresh token ends every token it
   * has given, older access tokens included, as GitLab ends a grant. A refresh token already used ends nothing more.
   */
  const grantOf = new Map<string, number>();
  const pipelines = new Map<string, { checks: number }>();
  /** The commits reverted, as `POST /repository/commits/:sha/revert` does. */
  const reverted: string[] = [];
  /** The project's settings for updates: whether job tokens may push, and its pipeline schedules. */
  const updateSettings = {
    jobTokenPush: false,
    schedules: [] as FakeSchedule[],
    /** Its deploy keys, with the public half given. */
    deployKeys: [] as Array<{ id: number; title: string; key: string; can_push: boolean }>,
    /** Its CI/CD variables, by name and environment scope (`GOODFELLOW_DEPLOY_KEY goodfellow-publish`). */
    variables: new Map<
      string,
      { key: string; value: string; masked: boolean; protected: boolean; raw: boolean; environment_scope: string }
    >(),
  };
  let deployKeyIds = 0;
  let scheduleIds = 0;
  /** Pipelines the update ran in: scheduled, or started through the API, with the pages job's log. */
  const updateRuns: Array<{
    id: number;
    source: string;
    status: string;
    /** The publish job's status, where the pipeline has one. */
    publish?: string;
    variables?: Array<{ key: string; value: string }>;
    trace: string;
  }> = [];
  /** Simulates a scheduled (or API) pipeline whose pages job logged `trace`. */
  function addUpdateRun(run: {
    source?: string;
    status?: string;
    publish?: string;
    trace?: string;
    variables?: Array<{ key: string; value: string }>;
  }) {
    const added = { id: 1000 + updateRuns.length, source: "schedule", status: "success", trace: "", ...run };
    updateRuns.push(added);
    return added;
  }

  /** Pipelines started for plugins' tasks, with their `plugin-task` job's artifact. */
  const taskRuns: Array<{ id: number; job: number; variables: Record<string, string>; answer?: string }> = [];

  /** Failed jobs, by commit, which tests add with `failBuild()` and `cancelBuild()`. */
  const failures = new Map<
    string,
    { job: string; status: "failed" | "canceled"; failureReason: string; trace: string }
  >();

  /**
   * Simulates the pipeline for a commit failing: its `pages` job (or another,
   * such as `pages:deploy`) fails for a GitLab failure reason, with a log.
   */
  function failBuild(sha: string, failure: { job?: string; failureReason?: string; trace?: string } = {}): void {
    if (!pipelines.has(sha)) pipelines.set(sha, { checks: 0 });
    failures.set(sha, {
      job: failure.job ?? "pages",
      status: "failed",
      failureReason: failure.failureReason ?? "script_failure",
      trace: failure.trace ?? "",
    });
  }

  /** Simulates a commit's `pages` job being cancelled, as a newer pipeline on the branch cancels an interruptible one. */
  function cancelBuild(sha: string): void {
    if (!pipelines.has(sha)) pipelines.set(sha, { checks: 0 });
    failures.set(sha, { job: "pages", status: "canceled", failureReason: "", trace: "" });
  }

  const pipelineId = (sha: string) => [...pipelines.keys()].indexOf(sha) + 1;
  const requests: Request[] = [];
  let counter = 0;
  let graphqlReads = 0;
  const created = new Map<string, FakeCreatedProject>();
  const pages: FakeGitLabPages | undefined = options.pages
    ? {
        uniqueDomain: options.pages.uniqueDomain ?? true,
        forceHttps: true,
        primaryDomain: null,
        domains: new Map(),
        dnsReady: new Set(),
      }
    : undefined;

  function pagesUrl(): string {
    const [namespace = "", ...rest] = options.project.split("/");
    return pages?.uniqueDomain
      ? `https://${rest.join("-")}-1a2b3c.gitlab.io`
      : `https://${namespace}.gitlab.io/${rest.join("/")}`;
  }

  /** GitLab Pages' settings and custom domains, for the site's own project. */
  async function handlePages(request: Request, rest: string, accessLevel: number): Promise<Response | undefined> {
    if (!rest.startsWith("/pages")) return undefined;
    if (!pages) return json({ message: "404 Not Found" }, 404);
    if (accessLevel < 40) return json({ message: "403 Forbidden" }, 403);
    const method = request.method;
    const domainJson = (name: string, domain: FakePagesDomain) => ({
      domain: name,
      url: `https://${name}`,
      verified: domain.verified,
      verification_code: domain.verificationCode,
      auto_ssl_enabled: true,
      certificate: domain.certificate ? { subject: `/CN=${name}`, expired: false } : null,
    });
    if (rest === "/pages" && method === "GET") {
      return json({
        url: pagesUrl(),
        is_unique_domain_enabled: pages.uniqueDomain,
        force_https: pages.forceHttps,
        primary_domain: pages.primaryDomain,
      });
    }
    if (rest === "/pages" && method === "PATCH") {
      const body = (await request.json()) as {
        pages_unique_domain_enabled?: boolean;
        pages_https_only?: boolean;
        pages_primary_domain?: string;
      };
      if (body.pages_primary_domain !== undefined && !pages.domains.has(body.pages_primary_domain)) {
        return json({ message: "Primary domain must be one of the project's domains" }, 400);
      }
      if (body.pages_unique_domain_enabled !== undefined) pages.uniqueDomain = body.pages_unique_domain_enabled;
      if (body.pages_https_only !== undefined) pages.forceHttps = body.pages_https_only;
      if (body.pages_primary_domain !== undefined) pages.primaryDomain = body.pages_primary_domain;
      return json({ url: pagesUrl(), is_unique_domain_enabled: pages.uniqueDomain, force_https: pages.forceHttps });
    }
    if (rest === "/pages/domains" && method === "GET") {
      return json([...pages.domains].map(([name, domain]) => domainJson(name, domain)));
    }
    if (rest === "/pages/domains" && method === "POST") {
      const body = (await request.json()) as { domain: string };
      if (pages.domains.has(body.domain)) return json({ message: { domain: ["has already been taken"] } }, 400);
      if (!/^[a-z0-9.-]+\.[a-z]+$/.test(body.domain)) return json({ message: { domain: ["is invalid"] } }, 400);
      counter += 1;
      const domain = { verified: false, verificationCode: `code-${counter}`, certificate: false };
      pages.domains.set(body.domain, domain);
      return json(domainJson(body.domain, domain), 201);
    }
    const one = rest.match(/^\/pages\/domains\/([^/]+)(\/verify)?$/);
    const name = decodeURIComponent(one?.[1] ?? "");
    const domain = pages.domains.get(name);
    if (!one || !domain) return json({ message: "404 Not Found" }, 404);
    if (one[2] && method === "PUT") {
      if (!pages.dnsReady.has(name)) return json({ message: "Failed to verify domain ownership" }, 400);
      domain.verified = true;
      return json(domainJson(name, domain));
    }
    if (method === "GET") return json(domainJson(name, domain));
    if (method === "DELETE") {
      pages.domains.delete(name);
      if (pages.primaryDomain === name) pages.primaryDomain = null;
      return new Response(null, { status: 204 });
    }
    return json({ message: "404 Not Found" }, 404);
  }
  const groups = (options.groups ?? []).map((group, index) => ({ id: 100 + index, path: group }));

  /** Creating projects, and committing to the projects created, as the setup page does. */
  async function handleCreated(request: Request, path: string, user: FakeGitLabUser): Promise<Response | undefined> {
    if (path === "/namespaces") {
      return json([
        { id: 1, kind: "user", full_path: user.username, name: user.name ?? user.username },
        ...groups.map((group) => ({ id: group.id, kind: "group", full_path: group.path, name: group.path })),
      ]);
    }
    if (path === "/projects" && request.method === "POST") {
      const body = (await request.json()) as {
        name: string;
        path: string;
        namespace_id?: number;
        visibility: string;
        description?: string;
        pages_access_level?: string;
      };
      const namespace =
        body.namespace_id === undefined || body.namespace_id === 1
          ? user.username
          : groups.find((group) => group.id === body.namespace_id)?.path;
      if (!namespace) return json({ message: "404 Namespace Not Found" }, 404);
      if (!/^[\w.-]+$/.test(body.path)) return json({ message: { path: ["is invalid"] } }, 400);
      const fullPath = `${namespace}/${body.path}`;
      if (created.has(fullPath) || fullPath === options.project) {
        return json({ message: { name: ["has already been taken"] } }, 400);
      }
      counter += 1;
      const project: FakeCreatedProject = {
        id: 1000 + counter,
        path: fullPath,
        visibility: body.visibility,
        description: body.description,
        pagesAccessLevel: body.pages_access_level,
        repo: new FakeRepo({}),
        jobTokenAllowlist: [],
        jobTokenPush: false,
        deployKeys: [],
        variables: new Map(),
        protectedMain: true,
        schedules: [],
        pagesDomains: [],
      };
      created.set(fullPath, project);
      return json({ id: project.id, path_with_namespace: fullPath, web_url: `${webUrl}/${fullPath}` }, 201);
    }
    const match = path.match(/^\/projects\/([^/]+)(\/.*)?$/);
    const key = decodeURIComponent(match?.[1] ?? "");
    const project = created.get(key) ?? [...created.values()].find((candidate) => String(candidate.id) === key);
    if (!match || !project) return undefined;
    const rest = match[2] ?? "";
    if (rest === "" && request.method === "GET") {
      return json({
        id: project.id,
        path_with_namespace: project.path,
        default_branch: "main",
        ci_push_repository_for_job_token_allowed: project.jobTokenPush,
      });
    }
    if (rest === "" && request.method === "PUT") {
      const body = (await request.json()) as { ci_push_repository_for_job_token_allowed?: boolean };
      if (options.refuseConnections?.includes("push")) return json({ message: "403 Forbidden" }, 403);
      if (body.ci_push_repository_for_job_token_allowed !== undefined) {
        project.jobTokenPush = body.ci_push_repository_for_job_token_allowed;
      }
      return json({ id: project.id, ci_push_repository_for_job_token_allowed: project.jobTokenPush });
    }
    if (rest === "/job_token_scope/allowlist" && request.method === "POST") {
      // GitLab takes only the project's number here, as it says.
      if (!/^\d+$/.test(key)) return json({ error: "id is invalid" }, 400);
      const body = (await request.json()) as { target_project_id: number };
      if (options.refuseConnections?.includes("allowlist")) return json({ message: "403 Forbidden" }, 403);
      if (![...created.values()].some((candidate) => candidate.id === body.target_project_id)) {
        return json({ message: "404 Project Not Found" }, 404);
      }
      if (!project.jobTokenAllowlist.includes(body.target_project_id)) {
        project.jobTokenAllowlist.push(body.target_project_id);
      }
      return json({ source_project_id: project.id, target_project_id: body.target_project_id }, 201);
    }
    if (rest === "/deploy_keys" && request.method === "GET") return json(project.deployKeys);
    if (rest === "/deploy_keys" && request.method === "POST") {
      if (options.refuseConnections?.includes("push")) return json({ message: "403 Forbidden" }, 403);
      const body = (await request.json()) as { title: string; key: string; can_push?: boolean };
      const added = {
        id: 500 + project.deployKeys.length,
        title: body.title,
        key: body.key,
        can_push: !!body.can_push,
      };
      project.deployKeys.push({ ...added, mayPush: false });
      return json(added, 201);
    }
    const createdKey = rest.match(/^\/deploy_keys\/(\d+)$/);
    if (createdKey && request.method === "DELETE") {
      project.deployKeys = project.deployKeys.filter((candidate) => candidate.id !== Number(createdKey[1]));
      return new Response(null, { status: 204 });
    }
    const levels = () => ({
      name: "main",
      push_access_levels: [
        { id: 1, access_level: 40, deploy_key_id: null },
        ...project.deployKeys.flatMap((candidate) =>
          candidate.mayPush ? [{ id: 100 + candidate.id, access_level: 40, deploy_key_id: candidate.id }] : [],
        ),
      ],
    });
    if (rest === "/protected_branches" && request.method === "GET")
      return json(project.protectedMain ? [levels()] : []);
    if (rest === "/protected_tags" && request.method === "GET") return json([]);
    if (rest === "/protected_branches/main" && request.method === "GET") {
      return project.protectedMain ? json(levels()) : json({ message: "404 Not found" }, 404);
    }
    if (rest === "/protected_branches" && request.method === "POST") {
      project.protectedMain = true;
      return json(levels(), 201);
    }
    if (rest === "/protected_branches/main" && request.method === "PATCH") {
      const body = (await request.json()) as { allowed_to_push?: Array<{ deploy_key_id?: number }> };
      for (const level of body.allowed_to_push ?? []) {
        const found = project.deployKeys.find((candidate) => candidate.id === level.deploy_key_id);
        if (found) found.mayPush = true;
      }
      return json(levels());
    }
    if (rest.startsWith("/variables/") && request.method === "PUT")
      return json({ message: "404 Variable Not Found" }, 404);
    if (rest === "/variables" && request.method === "POST") {
      const body = (await request.json()) as {
        key: string;
        value: string;
        masked: boolean;
        protected: boolean;
        environment_scope: string;
      };
      project.variables.set(`${body.key} ${body.environment_scope}`, body);
      return json(body, 201);
    }
    if (rest === "/pages/domains" && request.method === "POST") {
      const body = (await request.json()) as { domain: string };
      if (options.takenDomains?.includes(body.domain))
        return json({ message: { domain: ["has already been taken"] } }, 400);
      project.pagesDomains.push(body.domain);
      return json({ domain: body.domain, url: `https://${body.domain}` }, 201);
    }
    if (rest === "/pipeline_schedules" && request.method === "POST") {
      const body = (await request.json()) as { description: string; ref: string; cron: string; active?: boolean };
      if (options.refuseConnections?.includes("schedule")) {
        return json({ message: { ref: ["is ambiguous"] } }, 400);
      }
      if (project.repo.files().size === 0) return json({ message: { ref: ["is ambiguous"] } }, 400);
      project.schedules.push({ ...body, active: body.active !== false });
      return json({ id: project.schedules.length, ...body }, 201);
    }
    if (rest === "/repository/commits" && request.method === "POST") {
      const body = (await request.json()) as {
        branch: string;
        commit_message: string;
        actions: { action: string; file_path: string; content?: string; encoding?: string }[];
      };
      const sha = project.repo.commit(
        body.actions.map((action) =>
          action.encoding === "base64"
            ? { path: action.file_path, bytes: decodeBase64(action.content ?? "") }
            : { path: action.file_path, content: action.content ?? "" },
        ),
        body.commit_message,
        { branch: body.branch },
      );
      return json({ id: sha, message: body.commit_message }, 201);
    }
    return json({ message: "404 Not Found" }, 404);
  }

  function commit(changes: FileChange[], message: string, author?: string, branch = repo.defaultBranch): string {
    const sha = repo.commit(changes, message, { author, branch });
    // Only the default branch runs the pages job, as the starters' pipeline does.
    if (options.deployAfterChecks !== undefined && branch === repo.defaultBranch) pipelines.set(sha, { checks: 0 });
    return sha;
  }

  function issueTokens(user: FakeGitLabUser, grant?: number) {
    counter += 1;
    const access = `oauth-access-${counter}`;
    const refresh = `oauth-refresh-${counter}`;
    tokens.set(access, user);
    refreshTokens.set(refresh, user);
    grantOf.set(access, grant ?? counter);
    grantOf.set(refresh, grant ?? counter);
    return {
      access_token: access,
      refresh_token: refresh,
      expires_in: options.oauth?.expiresIn ?? 7200,
      token_type: "Bearer",
    };
  }

  /**
   * What GitLab's sign-in page does once the person approves: returns the
   * address the browser is sent back to, with a one-time code.
   */
  function authorize(authorizeUrl: string): string {
    const url = new URL(authorizeUrl);
    const params = url.searchParams;
    if (params.get("client_id") !== options.oauth?.clientId) throw new Error("Unknown OAuth application");
    if (params.get("code_challenge_method") !== "S256") throw new Error("PKCE with S256 is required");
    counter += 1;
    const code = `code-${counter}`;
    codes.set(code, { challenge: params.get("code_challenge") ?? "", redirectUri: params.get("redirect_uri") ?? "" });
    const back = new URL(params.get("redirect_uri") ?? "");
    back.searchParams.set("code", code);
    back.searchParams.set("state", params.get("state") ?? "");
    return back.toString();
  }

  async function handle(request: Request): Promise<Response> {
    requests.push(request.clone());
    const url = new URL(request.url);

    if (url.pathname === "/oauth/token" && request.method === "POST") {
      const body = new URLSearchParams(await request.text());
      if (body.get("client_id") !== options.oauth?.clientId || !options.oauth)
        return json({ error: "invalid_client" }, 401);
      if (body.get("grant_type") === "authorization_code") {
        const issued = codes.get(body.get("code") ?? "");
        codes.delete(body.get("code") ?? "");
        if (!issued || issued.redirectUri !== body.get("redirect_uri")) return json({ error: "invalid_grant" }, 400);
        if ((await sha256Base64Url(body.get("code_verifier") ?? "")) !== issued.challenge) {
          return json({ error: "invalid_grant", error_description: "PKCE verification failed" }, 400);
        }
        return json(issueTokens(options.oauth.user));
      }
      if (body.get("grant_type") === "refresh_token") {
        const used = body.get("refresh_token") ?? "";
        const user = refreshTokens.get(used);
        refreshTokens.delete(used);
        return user ? json(issueTokens(user, grantOf.get(used))) : json({ error: "invalid_grant" }, 400);
      }
      return json({ error: "unsupported_grant_type" }, 400);
    }

    if (url.pathname === "/oauth/revoke" && request.method === "POST") {
      const body = new URLSearchParams(await request.text());
      if (body.get("client_id") !== options.oauth?.clientId || !options.oauth) {
        return json({ error: "invalid_client" }, 401);
      }
      const token = body.get("token") ?? "";
      tokens.delete(token);
      const grant = grantOf.get(token);
      if (grant !== undefined && refreshTokens.has(token)) {
        for (const [given, of] of grantOf) {
          if (of !== grant) continue;
          tokens.delete(given);
          refreshTokens.delete(given);
        }
      }
      // GitLab answers 200 whether or not it knew the token, as OAuth's revocation asks.
      return json({});
    }

    if (url.pathname === "/api/graphql" && request.method === "POST") {
      if (!tokens.has(request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "")) {
        return json({ message: "401 Unauthorized" }, 401);
      }
      const { variables } = (await request.json()) as {
        variables: { project: string; ref: string; paths: string[] };
      };
      if (variables.project !== options.project) return json({ data: { project: null } });
      graphqlReads += 1;
      const files = repo.files(variables.ref);
      const nodes = variables.paths.flatMap((path) => {
        const content = files.get(path);
        if (content === undefined) return [];
        // GitLab gives sizes as BigInt, which arrive as strings.
        return [
          {
            path,
            rawTextBlob: typeof content === "string" ? content : null,
            size: String(fakeFileBytes(content).length),
          },
        ];
      });
      return json({ data: { project: { repository: { blobs: { nodes } } } } });
    }
    if (!url.pathname.startsWith("/api/v4/")) return json({ message: "404 Not Found" }, 404);
    const user = tokens.get(request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
    if (!user) return json({ message: "401 Unauthorized" }, 401);
    // Keep the encoded project path intact: split on raw slashes only.
    const path = url.pathname.slice("/api/v4".length);

    if (path === "/user")
      return json({ username: user.username, name: user.name, avatar_url: `https://avatars.example/${user.username}` });

    const setup = await handleCreated(request, path, user);
    if (setup) return setup;

    // The projects the user is a member of, as the Claude connector lists them.
    if (path === "/projects" && request.method === "GET") {
      const level = members.get(accounts.get(user.username) ?? 0)?.accessLevel ?? 0;
      const min = Number(url.searchParams.get("min_access_level") ?? "0");
      return json(
        level > 0 && level >= min ? [{ path_with_namespace: options.project, default_branch: repo.defaultBranch }] : [],
      );
    }

    if (path === "/users") {
      const name = url.searchParams.get("username") ?? "";
      const id = [...accounts].find(([username]) => username.toLowerCase() === name.toLowerCase())?.[1];
      return json(id === undefined ? [] : [{ id, username: name }]);
    }

    const projectMatch = path.match(/^\/projects\/([^/]+)(\/.*)?$/);
    if (!projectMatch || decodeURIComponent(projectMatch[1] ?? "") !== options.project)
      return json({ message: "404 Project Not Found" }, 404);
    const rest = projectMatch[2] ?? "";
    const accessLevel = members.get(accounts.get(user.username) ?? 0)?.accessLevel ?? 0;
    const pagesResponse = await handlePages(request, rest, accessLevel);
    if (pagesResponse) return pagesResponse;
    const membersResponse = await handleMembers(request, url, rest, accessLevel);
    if (membersResponse) return membersResponse;

    if (rest === "" && request.method !== "PUT") {
      return json({
        default_branch: repo.defaultBranch,
        visibility: options.visibility ?? "private",
        permissions: { project_access: { access_level: accessLevel }, group_access: null },
        ci_push_repository_for_job_token_allowed: updateSettings.jobTokenPush,
      });
    }

    if (rest === "/repository/branches" && request.method === "GET") {
      // GitLab's search takes ^ for "starts with".
      const search = url.searchParams.get("search") ?? "";
      const matches = (name: string) =>
        search.startsWith("^") ? name.startsWith(search.slice(1)) : name.includes(search);
      return json(
        onePage(
          url,
          [...repo.branches].filter(([name]) => matches(name)),
        ).map(([name, sha]) => ({
          name,
          commit: { id: sha },
        })),
      );
    }
    if (rest === "/repository/branches" && request.method === "POST") {
      if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
      const name = url.searchParams.get("branch") ?? "";
      const ref = url.searchParams.get("ref") ?? "";
      if (repo.branches.has(name)) return json({ message: "Branch already exists" }, 400);
      const sha = repo.branches.get(ref) ?? (repo.commitAt(ref) ? ref : undefined);
      if (!sha) return json({ message: "Invalid reference name" }, 400);
      repo.branches.set(name, sha);
      return json({ name, commit: { id: sha } }, 201);
    }
    const branch = rest.match(/^\/repository\/branches\/(.+)$/);
    if (branch && request.method === "DELETE") {
      if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
      const name = decodeURIComponent(branch[1] ?? "");
      if (!repo.branches.has(name)) return json({ message: "404 Branch Not Found" }, 404);
      repo.branches.delete(name);
      return new Response(null, { status: 204 });
    }
    if (branch) {
      const sha = repo.branches.get(decodeURIComponent(branch[1] ?? ""));
      return sha ? json({ commit: { id: sha } }) : json({ message: "404 Branch Not Found" }, 404);
    }

    if (rest === "/repository/merge_base") {
      const refs = url.searchParams.getAll("refs[]").map((ref) => repo.branches.get(ref) ?? ref);
      if (refs.length !== 2 || refs.some((ref) => !repo.commitAt(ref))) {
        return json({ message: "Could not find ref" }, 400);
      }
      const base = repo.mergeBase(refs[0] ?? "", refs[1] ?? "");
      return base ? json({ id: base }) : json({ message: "404 Not Found" }, 404);
    }

    if (rest === "/merge_requests" && request.method === "POST") {
      if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
      const body = (await request.json()) as {
        source_branch: string;
        target_branch: string;
        title: string;
        description?: string;
      };
      if (!repo.branches.has(body.source_branch) || !repo.branches.has(body.target_branch)) {
        return json({ message: ["Source branch does not exist"] }, 422);
      }
      if (repo.reviews.some((review) => review.branch === body.source_branch && review.state === "open")) {
        return json({ message: ["Another open merge request already exists for this source branch"] }, 409);
      }
      const review = repo.openReview(body.source_branch, body.title, body.description ?? "", body.target_branch);
      return json(
        { iid: review.number, web_url: `${webUrl}/${options.project}/-/merge_requests/${review.number}` },
        201,
      );
    }
    if (rest === "/merge_requests" && request.method === "GET") {
      const source = url.searchParams.get("source_branch");
      const found = repo.reviews.filter((review) => review.state === "open" && (!source || review.branch === source));
      return json(
        onePage(url, found).map((review) => ({
          iid: review.number,
          title: review.title,
          source_branch: review.branch,
          // The site's project is 1, and a fork's another.
          source_project_id: review.fork ? 2 : 1,
          target_project_id: 1,
          web_url: `${webUrl}/${options.project}/-/merge_requests/${review.number}`,
        })),
      );
    }
    const mergeRequest = rest.match(/^\/merge_requests\/(\d+)$/);
    if (mergeRequest && request.method === "PUT") {
      if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
      const review = repo.reviews.find((found) => found.number === Number(mergeRequest[1]));
      if (!review) return json({ message: "404 Not found" }, 404);
      const body = (await request.json()) as { reviewer_ids?: number[]; state_event?: string };
      if (body.reviewer_ids) {
        // GitLab's free plan takes one reviewer.
        if (body.reviewer_ids.length > 1 && !options.premium) return json({ message: "Too many reviewers" }, 400);
        const names = new Map([...accounts].map(([username, id]) => [id, username]));
        review.reviewers = body.reviewer_ids.flatMap((id) => names.get(id) ?? []);
      }
      if (body.state_event === "close") review.state = "closed";
      return json({ iid: review.number, state: review.state === "open" ? "opened" : review.state });
    }

    if (rest === "/repository/tree") {
      const ref = url.searchParams.get("ref") ?? repo.defaultBranch;
      const dir = url.searchParams.get("path") ?? "";
      const perPage = Number(url.searchParams.get("per_page") ?? 20);
      const page = Number(url.searchParams.get("page") ?? 1);
      const entries = [...repo.files(ref)]
        .filter(([file]) => file.startsWith(`${dir}/`))
        .map(([file, content]) => ({
          id: repo.blobSha(content),
          type: "blob",
          path: file,
          name: file.split("/").at(-1),
        }));
      if (entries.length === 0) return json({ message: "404 Tree Not Found" }, 404);
      return json(entries.slice((page - 1) * perPage, page * perPage));
    }

    const blob = rest.match(/^\/repository\/blobs\/([0-9a-f]{40})\/raw$/);
    if (blob) {
      const content = repo.blobs.get(blob[1] ?? "");
      return content === undefined
        ? json({ message: "404 Blob Not Found" }, 404)
        : new Response(fakeFileBytes(content));
    }

    const raw = rest.match(/^\/repository\/files\/([^/]+)\/raw$/);
    if (raw) {
      const ref = url.searchParams.get("ref") ?? repo.defaultBranch;
      if (!repo.commitAt(repo.branches.get(ref) ?? ref)) return json({ message: "404 Commit Not Found" }, 404);
      const content = repo.files(ref).get(decodeURIComponent(raw[1] ?? ""));
      return content === undefined
        ? json({ message: "404 File Not Found" }, 404)
        : new Response(fakeFileBytes(content));
    }

    const file = rest.match(/^\/repository\/files\/([^/]+)$/);
    if (file) {
      const filePath = decodeURIComponent(file[1] ?? "");
      const ref = url.searchParams.get("ref") ?? repo.defaultBranch;
      const lastCommit = repo.files(ref).has(filePath) ? repo.lastCommitFor(filePath, ref) : undefined;
      return lastCommit
        ? json({ file_path: filePath, last_commit_id: lastCommit })
        : json({ message: "404 File Not Found" }, 404);
    }

    if (rest === "/repository/commits" && request.method === "POST") {
      if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
      const pushTo = (await request.clone().json()) as { branch: string };
      if (accessLevel < (protectedBranches.get(pushTo.branch)?.push ?? 0)) {
        return json({ message: "You are not allowed to push into this branch" }, 403);
      }
      const body = (await request.json()) as {
        branch: string;
        commit_message: string;
        author_name?: string;
        author_email?: string;
        actions: Array<{
          action: string;
          file_path: string;
          content?: string;
          encoding?: string;
          last_commit_id?: string;
        }>;
      };
      const files = repo.files(body.branch);
      for (const action of body.actions) {
        if (action.action === "create" && files.has(action.file_path)) {
          return json({ message: "A file with this name already exists" }, 400);
        }
        if ((action.action === "update" || action.action === "delete") && !files.has(action.file_path)) {
          return json({ message: "A file with this name doesn't exist" }, 400);
        }
        if (action.last_commit_id && repo.lastCommitFor(action.file_path, body.branch) !== action.last_commit_id) {
          return json(
            { message: "You are attempting to update a file that has changed since you started editing it." },
            400,
          );
        }
      }
      const sha = commit(
        body.actions.map((action) =>
          action.action === "delete"
            ? { path: action.file_path, delete: true as const }
            : action.encoding === "base64"
              ? { path: action.file_path, bytes: decodeBase64(action.content ?? "") }
              : { path: action.file_path, content: action.content ?? "" },
        ),
        body.commit_message,
        // A commit can name another author, as a full-stack site's server names its editors.
        body.author_name ?? user.name ?? user.username,
        body.branch,
      );
      if (body.author_name && body.author_email) {
        commitAuthors.set(sha, { name: body.author_name, email: body.author_email });
      }
      // As GitLab answers: the new commit, with its parent.
      const parent = repo.commitAt(sha)?.parent;
      return json({ id: sha, message: body.commit_message, parent_ids: parent ? [parent] : [] }, 201);
    }

    if (rest === "/repository/commits" && request.method === "GET") {
      const ref = url.searchParams.get("ref_name") ?? repo.defaultBranch;
      const file = url.searchParams.get("path");
      if (!repo.commitAt(repo.branches.get(ref) ?? ref)) return json({ message: "404 Reference Not Found" }, 404);
      const perPage = Number(url.searchParams.get("per_page") ?? 20);
      const page = Number(url.searchParams.get("page") ?? 1);
      const commits = file ? repo.history(file, ref) : [];
      return json(
        commits.slice((page - 1) * perPage, page * perPage).map((commit) => ({
          id: commit.sha,
          title: commit.message.split("\n")[0],
          message: commit.message,
          author_name: commit.author ?? "GitLab",
          authored_date: commit.date,
          committed_date: commit.date,
        })),
      );
    }

    // As GitLab reverts a commit: a new commit on the branch putting back what it changed, refused where a
    // later commit changed the same files.
    const revertSha = rest.match(/^\/repository\/commits\/([0-9a-f]{40})\/revert$/)?.[1];
    if (revertSha && request.method === "POST") {
      if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
      const { branch } = (await request.json()) as { branch: string };
      const found = repo.commitAt(revertSha);
      if (!found?.parent) return json({ message: "404 Commit Not Found" }, 404);
      const before = repo.files(found.parent);
      const after = repo.files(revertSha);
      const now = repo.files(branch);
      const paths = repo.changedPaths(found.parent, revertSha);
      if (paths.some((changed) => !sameFile(now.get(changed), after.get(changed)))) {
        return json({ message: "Sorry, we cannot revert this commit automatically." }, 400);
      }
      reverted.push(revertSha);
      const sha = commit(
        paths.map((changed) => {
          const old = before.get(changed);
          if (old === undefined) return { path: changed, delete: true as const };
          return typeof old === "string" ? { path: changed, content: old } : { path: changed, bytes: old };
        }),
        `Revert "${found.message.split("\n")[0]}"`,
        user.name ?? user.username,
        branch,
      );
      return json({ id: sha, parent_ids: [repo.commitAt(sha)?.parent] }, 201);
    }

    const commitSha = rest.match(/^\/repository\/commits\/([0-9a-f]{40})$/)?.[1];
    if (commitSha) {
      const found = repo.commitAt(commitSha);
      if (!found) return json({ message: "404 Commit Not Found" }, 404);
      return json({ id: commitSha, parent_ids: found.parent ? [found.parent] : [] });
    }

    if (rest === "/repository/compare") {
      const changed = repo.changedPaths(url.searchParams.get("from") ?? "", url.searchParams.get("to") ?? "");
      return json({ diffs: changed.map((changedPath) => ({ old_path: changedPath, new_path: changedPath })) });
    }

    const statuses = rest.match(/^\/repository\/commits\/([0-9a-f]{40})\/statuses$/);
    if (statuses) {
      const pipeline = pipelines.get(statuses[1] ?? "");
      if (!pipeline) return json([]);
      const failure = failures.get(statuses[1] ?? "");
      if (failure) {
        const id = pipelineId(statuses[1] ?? "");
        return json([
          { name: failure.job, status: failure.status, target_url: `${webUrl}/${options.project}/-/jobs/${id}` },
        ]);
      }
      pipeline.checks += 1;
      const done = pipeline.checks > (options.deployAfterChecks ?? 0);
      return json([
        {
          name: options.deployJob ?? "pages",
          status: done ? "success" : "running",
          target_url: `${webUrl}/${options.project}/-/jobs/1`,
        },
      ]);
    }

    if (rest === "/pipelines" && url.searchParams.has("ref")) {
      return json(
        [...updateRuns].reverse().map((run) => ({
          id: run.id,
          source: run.source,
          status: run.status,
          created_at: "2026-01-05T04:17:00Z",
          web_url: `${webUrl}/${options.project}/-/pipelines/${run.id}`,
        })),
      );
    }
    if (rest === "/pipeline" && request.method === "POST") {
      if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
      const body = (await request.json()) as { ref: string; variables?: Array<{ key: string; value: string }> };
      const variables = Object.fromEntries((body.variables ?? []).map(({ key, value }) => [key, value]));
      if (variables.GOODFELLOW_TASK_PLUGIN) {
        const id = 90_000 + taskRuns.length;
        taskRuns.push({ id, job: id + 50_000, variables, answer: await options.tasks?.(variables) });
        return json({ id, status: "created" }, 201);
      }
      const run = addUpdateRun({ source: "api", status: "created", variables: body.variables });
      return json({ id: run.id, status: run.status }, 201);
    }
    if (rest === "/pipeline_schedules") {
      if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
      if (request.method === "POST") {
        const body = (await request.json()) as {
          ref: string;
          cron: string;
          cron_timezone?: string;
          description?: string;
          active?: boolean;
        };
        // Schedules for a protected branch need permission to merge to it, as on GitLab.
        const protection = protectedBranches.get(body.ref);
        if (protection && accessLevel < protection.merge) return json({ message: "403 Forbidden" }, 403);
        const schedule: FakeSchedule = {
          id: ++scheduleIds,
          ref: body.ref,
          cron: body.cron,
          active: body.active ?? true,
          ...(body.description !== undefined && { description: body.description }),
          ...(body.cron_timezone !== undefined && { cronTimezone: body.cron_timezone }),
          owner: user.username,
        };
        updateSettings.schedules.push(schedule);
        return json(schedule, 201);
      }
      return json(updateSettings.schedules);
    }
    const scheduleMatch = rest.match(/^\/pipeline_schedules\/(\d+)(\/variables)?(?:\/([\w-]+))?$/);
    if (scheduleMatch) {
      const schedule = updateSettings.schedules.find((candidate) => candidate.id === Number(scheduleMatch[1]));
      if (!schedule) return json({ message: "404 Not found" }, 404);
      const variables = () =>
        Object.entries(schedule.variables ?? {}).map(([key, value]) => ({ key, value, variable_type: "env_var" }));
      if (request.method === "GET" && !scheduleMatch[2]) {
        if (accessLevel < 30) return json({ message: "403 Forbidden" }, 403);
        return json({ ...schedule, variables: variables() });
      }
      // Only a schedule's owner or a Maintainer can change it.
      if (accessLevel < 30 || (accessLevel < 40 && schedule.owner !== user.username)) {
        return json({ message: "403 Forbidden" }, 403);
      }
      const key = scheduleMatch[3];
      if (scheduleMatch[2] && !key && request.method === "POST") {
        const body = (await request.json()) as { key: string; value: string };
        schedule.variables = { ...schedule.variables, [body.key]: body.value };
        return json(body, 201);
      }
      if (scheduleMatch[2] && key) {
        if (!(key in (schedule.variables ?? {}))) return json({ message: "404 Variable Not Found" }, 404);
        if (request.method === "PUT") {
          const body = (await request.json()) as { value: string };
          schedule.variables = { ...schedule.variables, [key]: body.value };
          return json({ key, value: body.value });
        }
        if (request.method === "DELETE") {
          const { [key]: _removed, ...rest } = schedule.variables ?? {};
          schedule.variables = rest;
          return json({ key });
        }
      }
      if (!scheduleMatch[2] && request.method === "PUT") {
        const body = (await request.json()) as { active?: boolean; cron?: string; description?: string };
        if (body.active !== undefined) schedule.active = body.active;
        if (body.cron !== undefined) schedule.cron = body.cron;
        if (body.description !== undefined) schedule.description = body.description;
        return json({ ...schedule, variables: variables() });
      }
      if (!scheduleMatch[2] && request.method === "DELETE") {
        updateSettings.schedules = updateSettings.schedules.filter((candidate) => candidate !== schedule);
        return new Response(null, { status: 204 });
      }
    }
    if (rest === "/deploy_keys" || rest.startsWith("/deploy_keys/")) {
      if (accessLevel < 40) return json({ message: "403 Forbidden" }, 403);
      if (rest === "/deploy_keys" && request.method === "GET") return json(updateSettings.deployKeys);
      if (rest === "/deploy_keys" && request.method === "POST") {
        const body = (await request.json()) as { title: string; key: string; can_push?: boolean };
        if (!body.key.startsWith("ssh-ed25519 ")) return json({ message: { key: ["is invalid"] } }, 400);
        const added = { id: ++deployKeyIds, title: body.title, key: body.key, can_push: body.can_push ?? false };
        updateSettings.deployKeys.push(added);
        return json(added, 201);
      }
      const id = Number(rest.slice("/deploy_keys/".length));
      if (request.method === "DELETE") {
        if (!updateSettings.deployKeys.some((key) => key.id === id)) return json({ message: "404 Not found" }, 404);
        updateSettings.deployKeys = updateSettings.deployKeys.filter((key) => key.id !== id);
        for (const branch of protectedBranches.values()) {
          branch.deployKeys = branch.deployKeys?.filter((key) => key !== id);
        }
        return new Response(null, { status: 204 });
      }
    }
    if (rest === "/variables" || rest.startsWith("/variables/")) {
      if (accessLevel < 40) return json({ message: "403 Forbidden" }, 403);
      type Variable = {
        key: string;
        value: string;
        masked?: boolean;
        protected?: boolean;
        raw?: boolean;
        environment_scope?: string;
      };
      const named = rest.slice("/variables/".length);
      const scope = url.searchParams.get("filter[environment_scope]") ?? "*";
      const stored = (body: Variable) => ({
        key: body.key,
        value: body.value,
        masked: body.masked ?? false,
        protected: body.protected ?? false,
        raw: body.raw ?? false,
        environment_scope: body.environment_scope ?? "*",
      });
      if (rest === "/variables" && request.method === "POST") {
        const body = (await request.json()) as Variable;
        const id = `${body.key} ${body.environment_scope ?? "*"}`;
        if (updateSettings.variables.has(id)) return json({ message: { key: ["has already been taken"] } }, 400);
        if (body.masked && !/^[A-Za-z0-9+/=@:.~_-]{8,}$/.test(body.value)) {
          return json({ message: { value: ["is invalid"] } }, 400);
        }
        updateSettings.variables.set(id, stored(body));
        return json(stored(body), 201);
      }
      const found = updateSettings.variables.get(`${named} ${scope}`);
      if (named && !found) return json({ message: "404 Variable Not Found" }, 404);
      if (found && request.method === "GET") return json({ ...found, value: found.masked ? undefined : found.value });
      if (found && request.method === "PUT") {
        const body = (await request.json()) as Partial<Variable>;
        const changed = stored({ ...found, ...body, key: named, value: body.value ?? found.value });
        updateSettings.variables.set(`${named} ${changed.environment_scope}`, changed);
        return json(changed);
      }
    }
    if (rest === "" && request.method === "PUT") {
      if (accessLevel < 40) return json({ message: "403 Forbidden" }, 403);
      const body = (await request.json()) as { ci_push_repository_for_job_token_allowed?: boolean };
      if (body.ci_push_repository_for_job_token_allowed !== undefined) {
        updateSettings.jobTokenPush = body.ci_push_repository_for_job_token_allowed;
      }
      return json({ ci_push_repository_for_job_token_allowed: updateSettings.jobTokenPush });
    }
    const taskJobs = rest.match(/^\/pipelines\/(\d+)\/jobs$/);
    const taskRun = taskJobs && taskRuns.find((candidate) => candidate.id === Number(taskJobs[1]));
    if (taskRun) {
      return json([
        { id: taskRun.job, name: "plugin-task", status: taskRun.answer === undefined ? "failed" : "success" },
      ]);
    }
    const artifact = rest.match(/^\/jobs\/(\d+)\/artifacts\/(.+)$/);
    if (artifact) {
      const run = taskRuns.find((candidate) => candidate.job === Number(artifact[1]));
      return run?.answer !== undefined && artifact[2] === "goodfellow-task-result.json"
        ? new Response(`${run.answer}\n`)
        : json({ message: "404 Not Found" }, 404);
    }
    const updateJobs = rest.match(/^\/pipelines\/(\d{4,})\/jobs$/);
    if (updateJobs) {
      const run = updateRuns.find((candidate) => candidate.id === Number(updateJobs[1]));
      return run
        ? json([
            { id: run.id, name: options.updateJob ?? "pages", status: run.status },
            ...(run.publish ? [{ id: run.id + 100000, name: "publish", status: run.publish }] : []),
          ])
        : json({ message: "404 Not Found" }, 404);
    }
    const updateTrace = rest.match(/^\/jobs\/(\d{4,})\/trace$/);
    if (updateTrace) {
      const run = updateRuns.find((candidate) => candidate.id === Number(updateTrace[1]));
      return run ? new Response(run.trace) : json({ message: "404 Not Found" }, 404);
    }

    if (rest === "/pipelines") {
      const sha = url.searchParams.get("sha");
      return json(
        [...(options.external ? [] : pipelines.keys())]
          .map((pipelineSha, index) => ({ id: index + 1, sha: pipelineSha }))
          .filter((pipeline) => !sha || pipeline.sha === sha),
      );
    }

    const pipelineJobs = rest.match(/^\/pipelines\/(\d+)\/jobs$/);
    if (pipelineJobs) {
      const id = Number(pipelineJobs[1]);
      const sha = [...pipelines.keys()][id - 1];
      if (!sha) return json({ message: "404 Not Found" }, 404);
      const failure = failures.get(sha);
      return json([
        failure
          ? { id, name: failure.job, status: failure.status, failure_reason: failure.failureReason }
          : { id, name: "pages", status: "success" },
      ]);
    }

    const trace = rest.match(/^\/jobs\/(\d+)\/trace$/);
    if (trace) {
      const sha = [...pipelines.keys()][Number(trace[1]) - 1];
      const failure = sha ? failures.get(sha) : undefined;
      return failure ? new Response(failure.trace) : json({ message: "404 Not Found" }, 404);
    }

    return json({ message: "404 Not Found" }, 404);
  }

  return {
    reverted,
    /** How many GraphQL requests read files, as `readFiles()` makes. */
    get graphqlReads() {
      return graphqlReads;
    },
    /** The project's members by user id, invitations by email, and protected branches, which tests can change. */
    members,
    invitations,
    protectedBranches,
    protectedTags,
    protectionChanges,
    failBuild,
    cancelBuild,
    /** The project's update settings, and the pipelines the update ran in, which tests add with `addUpdateRun()`. */
    updateSettings,
    updateRuns,
    addUpdateRun,
    repo,
    /** Projects created through the API, by full path. */
    created,
    /** The site's GitLab Pages, if it has them, which tests can change. */
    pages,
    /** Who commits that named their author did name, by commit. */
    commitAuthors,
    requests,
    commit,
    authorize,
    /** Ends every OAuth access token GitLab has given, as their two hours running out does; refresh tokens still work. */
    expireAccessTokens: () => {
      for (const [token] of tokens) if (token.startsWith("oauth-access-")) tokens.delete(token);
    },
    handle,
    fetch: ((input: RequestInfo | URL, init?: RequestInit) => handle(new Request(input, init))) as typeof fetch,
  };
}

export type FakeGitLab = ReturnType<typeof fakeGitLab>;
