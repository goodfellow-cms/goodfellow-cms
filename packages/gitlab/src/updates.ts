import {
  type CodeRepository,
  DEPLOY_KEY_TITLE,
  DEPLOY_KEY_VARIABLE,
  encodeBase64,
  findUpdateResult,
  GitApiError,
  type GitBackend,
  isUpdateTarget,
  NIGHTLY_VARIABLE,
  type NightlyBuilds,
  type NightlyMode,
  newDeployKey,
  PREPARE_JOB,
  PUBLISH_ENVIRONMENT,
  PUBLISH_JOB,
  PUBLISH_MARK,
  type SiteUpdates,
  setupLines,
  type UpdateRun,
  UpdatesError,
} from "@goodfellow-cms/core";
import { type ApiOptions, gitlabJson, gitlabRequest } from "./api.js";
import { SCHEDULED_BUILD_DESCRIPTION } from "./scheduled-builds.js";

const CI_FILE = ".gitlab-ci.yml";
/** When the nightly schedule the Updates screen adds runs, in UTC, as the GitHub Pages workflow's does. */
export const NIGHTLY = "17 4 * * *";

interface Schedule {
  id: number;
  ref: string;
  active: boolean;
  description?: string;
  variables?: Array<{ key: string; value: string }>;
}

interface Pipeline {
  id: number;
  source?: string;
  status: string;
  created_at?: string;
  web_url?: string;
}

interface ProjectDeployKey {
  id: number;
  title: string;
  can_push?: boolean;
}

/**
 * Who a protection lets through: everyone with a role, or, whatever `access_level` says beside its id (40), a deploy
 * key or, on paid plans, one person or group.
 */
interface AccessLevel {
  id?: number;
  access_level: number | null;
  user_id?: number | null;
  group_id?: number | null;
  deploy_key_id?: number | null;
}

interface ProtectedBranch {
  name?: string;
  push_access_levels?: AccessLevel[];
  merge_access_levels?: AccessLevel[];
}

interface ProtectedTag {
  name?: string;
  create_access_levels?: AccessLevel[];
}

/**
 * How the site's pipeline publishes updates, read without its comments, so a commented-out job counts for
 * nothing: with the publish job's deploy key (`keyed`), with the job token (`job-token`, from before), or not.
 */
function publishing(ci: string | undefined): "keyed" | "job-token" | "missing" {
  const lines = ci === undefined ? "" : setupLines(ci).join("\n");
  if (lines.includes(PUBLISH_MARK)) return "keyed";
  return lines.includes("update --publish") ? "job-token" : "missing";
}

/**
 * The access levels the main branch already has where only wildcard protections cover it, such as `*` for
 * Maintainers: GitLab lets through whatever any of them does, so a protection of the branch's own made at those
 * levels changes nothing, where one for Developers would let more people push than before. Where the wildcards
 * covering it let no role through ("No one", 0), neither does the new one; Developers only where none covers it.
 */
function levelsCovering(protections: readonly ProtectedBranch[], branch: string): { push: number; merge: number } {
  const covering = protections.filter((protection) => protects(protection.name, branch));
  const lowest = (kind: "push_access_levels" | "merge_access_levels") => {
    const levels = covering
      .flatMap((protection) => protection[kind] ?? [])
      .filter((level) => !oneNamed(level))
      .map((level) => level.access_level)
      .filter((level): level is number => level !== null);
    const roles = levels.filter((level) => level > 0);
    if (roles.length > 0) return Math.min(...roles);
    return covering.length > 0 ? 0 : DEVELOPER;
  };
  return { push: lowest("push_access_levels"), merge: lowest("merge_access_levels") };
}

/** How many pages of the project's protected branches, or tags, are read, at most, before giving up. */
const PROTECTION_PAGES = 20;

/**
 * Every protected branch of the project, or tag, page by page, since a wildcard covering the main branch may be on any
 * of them: where there are more than can be read, nothing is protected anew, rather than for Developers.
 */
async function everyProtection<T>(api: ApiOptions, base: string, kind: "branches" | "tags"): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= PROTECTION_PAGES; page++) {
    const found = await gitlabJson<T[]>(api, `${base}/protected_${kind}?per_page=100&page=${page}`).catch(notAllowed);
    all.push(...found);
    if (found.length < 100) return all;
  }
  throw new UpdatesError(
    "publishing",
    `The project protects too many ${kind} to tell who could reach the publishing key. Remove the protections it doesn't need in GitLab's settings, then try again.`,
  );
}

/** GitLab's Maintainer role, which can read a project's variables, so nothing is kept from it. */
const MAINTAINER = 40;

/** The one person, group, or deploy key a level lets through, or `undefined` for one that's a role's. */
function oneNamed(level: AccessLevel): string | undefined {
  if (level.deploy_key_id) return `deploy key ${level.deploy_key_id}`;
  if (level.user_id) return `user ${level.user_id}`;
  return level.group_id ? `group ${level.group_id}` : undefined;
}

/** The lowest role any of the levels lets through, Maintainers where none does ("No one", or a deploy key alone). */
function lowestRole(levels: readonly AccessLevel[]): number {
  const roles = levels.map((level) => (oneNamed(level) ? 0 : (level.access_level ?? 0))).filter((level) => level > 0);
  return Math.min(MAINTAINER, ...roles);
}

/** Names as English lists them, five at most: `a`, `a and b`, `a, b, and c`, or `a, b, c, d, e, and 2 more`. */
function named(names: readonly string[]): string {
  const shown = names.length > 6 ? [...names.slice(0, 5), `${names.length - 5} more`] : [...names];
  const last = shown.pop() ?? "";
  if (shown.length === 0) return last;
  return `${shown.join(", ")}${shown.length > 1 ? "," : ""} and ${last}`;
}

/**
 * Refuses to go on where someone who can't change the main branch can change another protected branch, or make a
 * protected tag: GitLab gives a protected variable to any job there that names its environment, whatever the job, so
 * they could take the publishing key and publish to the main branch with it. A person, group, or deploy key let through
 * by name may be anyone's, so they count as someone who can't, unless the main branch lets them through by name too.
 */
async function refuseWeakerProtections(
  api: ApiOptions,
  base: string,
  branch: string,
  branches: readonly ProtectedBranch[],
): Promise<void> {
  const changing = (protection: ProtectedBranch) => [
    ...(protection.push_access_levels ?? []),
    ...(protection.merge_access_levels ?? []),
  ];
  const covering = branches.filter((protection) => protects(protection.name, branch));
  // A main branch nothing protects yet is about to be protected for Developers, the lowest role that pushes anywhere.
  if (covering.length === 0) return;
  const mainLevels = covering.flatMap(changing);
  const main = lowestRole(mainLevels);
  const mainNamed = new Set(mainLevels.map(oneNamed));
  const letsMoreIn = (levels: readonly AccessLevel[]) =>
    lowestRole(levels) < main ||
    levels.some((level) => oneNamed(level) !== undefined && !mainNamed.has(oneNamed(level)));
  const tags = await everyProtection<ProtectedTag>(api, base, "tags");
  const weaker = [
    ...branches.filter((protection) => !covering.includes(protection) && letsMoreIn(changing(protection))),
    ...tags.filter((tag) => letsMoreIn(tag.create_access_levels ?? [])),
  ].map((protection) => protection.name ?? "");
  if (weaker.length === 0) return;
  throw new UpdatesError(
    "exposed",
    `People who can't change ${branch} can change these protected branches or tags, whose jobs could read the publishing key: ${named(weaker)}.`,
  );
}

/**
 * Whether a protection's name, which may hold `*` wildcards, covers the whole branch name. Matched without a
 * regex, going back only to the last `*`, so the work grows with the two names' lengths whatever the name holds.
 */
export function protects(name: string | undefined, branch: string): boolean {
  if (!name) return false;
  let at = 0;
  let from = 0;
  let star = -1;
  let resume = 0;
  while (at < branch.length) {
    if (from < name.length && name[from] !== "*" && name[from] === branch[at]) {
      at++;
      from++;
    } else if (from < name.length && name[from] === "*") {
      star = from++;
      resume = at;
    } else if (star >= 0) {
      from = star + 1;
      at = ++resume;
    } else {
      return false;
    }
  }
  while (from < name.length && name[from] === "*") from++;
  return from === name.length;
}

/** GitLab's Developer role, which a branch it protects for the key lets push, as an unprotected branch does. */
const DEVELOPER = 30;

function notAllowed(error: unknown): never {
  if (error instanceof GitApiError && (error.status === 401 || error.status === 403)) {
    throw new UpdatesError("not-allowed", "Setting up updates on GitLab needs the Maintainer role in the project.");
  }
  throw error;
}

/** The variable holding the publishing key's private half, as only the publish job's environment gets it. */
function variablePath(base: string) {
  return `${base}/variables/${DEPLOY_KEY_VARIABLE}?${new URLSearchParams({ "filter[environment_scope]": PUBLISH_ENVIRONMENT })}`;
}
async function publishingKeys(api: ApiOptions, base: string): Promise<ProjectDeployKey[]> {
  const keys = await gitlabJson<ProjectDeployKey[]>(api, `${base}/deploy_keys?per_page=100`);
  return keys.filter((key) => key.title === DEPLOY_KEY_TITLE);
}

/**
 * Adds a new deploy key the publish job publishes with, lets it publish to
 * the main branch, protecting the branch for Developers where it wasn't, as
 * protected variables need, and gives its private half to the publish job's
 * environment alone. Keys added before are removed once the new one works,
 * since their private halves can't be read back, and job tokens can no
 * longer push, as only the publish job publishes. Nothing is made where another
 * protected branch or tag would let more people reach the key than may change
 * the main branch (`refuseWeakerProtections()`). The setup page makes it for
 * a site it creates, and the Updates screen when updates are turned on.
 */
export async function addPublishingKey(api: ApiOptions, project: string, branch: string): Promise<void> {
  const base = `/projects/${encodeURIComponent(project)}`;
  const protections = await everyProtection<ProtectedBranch>(api, base, "branches");
  await refuseWeakerProtections(api, base, branch, protections);
  const before = await publishingKeys(api, base).catch(notAllowed);
  const made = await newDeployKey(DEPLOY_KEY_TITLE);
  const added = await gitlabJson<ProjectDeployKey>(api, `${base}/deploy_keys`, {
    method: "POST",
    body: { title: DEPLOY_KEY_TITLE, key: made.publicKey, can_push: true },
  }).catch(notAllowed);
  try {
    const protectedPath = `${base}/protected_branches/${encodeURIComponent(branch)}`;
    const protection = await gitlabRequest(api, protectedPath, { allow: [404] }).catch(notAllowed);
    if (!protection.ok) {
      // As the wildcard protections covering it allow, or for Developers where none does, as protected variables
      // need the branch protected.
      const levels = levelsCovering(protections, branch);
      await gitlabRequest(api, `${base}/protected_branches`, {
        method: "POST",
        body: {
          name: branch,
          push_access_level: levels.push,
          merge_access_level: levels.merge,
          allow_force_push: false,
        },
      }).catch(notAllowed);
    }
    const allowed = await gitlabRequest(api, protectedPath, {
      method: "PATCH",
      body: { allowed_to_push: [{ deploy_key_id: added.id }] },
      allow: [400, 403, 404, 405, 422],
    }).catch(notAllowed);
    const after = allowed.ok ? ((await allowed.json()) as ProtectedBranch) : undefined;
    if (!after?.push_access_levels?.some((level) => level.deploy_key_id === added.id)) {
      throw new UpdatesError("publishing", "GitLab didn't let the publishing key push to the main branch.");
    }
    const variable = {
      value: encodeBase64(made.privateKey),
      masked: true,
      protected: true,
      raw: true,
      environment_scope: PUBLISH_ENVIRONMENT,
      description: "The private half of the deploy key Goodfellow's publish job publishes updates with.",
    };
    const updated = await gitlabRequest(api, variablePath(base), { method: "PUT", body: variable, allow: [404] }).catch(
      notAllowed,
    );
    if (updated.status === 404) {
      await gitlabRequest(api, `${base}/variables`, {
        method: "POST",
        body: { key: DEPLOY_KEY_VARIABLE, ...variable },
      }).catch(notAllowed);
    }
  } catch (error) {
    await gitlabRequest(api, `${base}/deploy_keys/${added.id}`, { method: "DELETE", allow: [404] }).catch(
      () => undefined,
    );
    throw error;
  }
  for (const key of before) {
    await gitlabRequest(api, `${base}/deploy_keys/${key.id}`, { method: "DELETE", allow: [404] }).catch(notAllowed);
  }
  await gitlabRequest(api, base, {
    method: "PUT",
    body: { ci_push_repository_for_job_token_allowed: false },
  }).catch(notAllowed);
}

/**
 * The site's nightly update, which runs in its prepare job on scheduled
 * pipelines, and on pipelines the Updates screen starts with `GOODFELLOW_UPDATE`.
 * Its publish job publishes it with a deploy key of its own, which `enable()`
 * adds (`gitlab-publish.ts` in core). Sites whose pipeline is from before then
 * publish from the job that made the update, with the job's own token, which
 * GitLab only allows once the project lets job tokens push.
 */
export function gitlabUpdates(
  api: ApiOptions,
  project: string,
  branch: string,
  readAt: (path: string) => Promise<string | undefined>,
  /** The job that runs `update`: the pages job in a site's own pipeline, or an `update` job, as the code project's. */
  jobName = "pages",
): SiteUpdates {
  const base = `/projects/${encodeURIComponent(project)}`;

  async function schedules() {
    return gitlabJson<Schedule[]>(api, `${base}/pipeline_schedules`);
  }
  /** The nightly schedule: the branch's, other than those the admin panel adds for scheduled changes. */
  async function nightlySchedule(): Promise<Schedule | undefined> {
    return (await schedules()).find(
      (schedule) =>
        (schedule.ref === branch || schedule.ref === `refs/heads/${branch}`) &&
        !schedule.description?.startsWith(SCHEDULED_BUILD_DESCRIPTION),
    );
  }

  /**
   * The nightly build setting: "never" turns the nightly schedule off, and
   * "every night" gives it `GOODFELLOW_NIGHTLY`, which the pages job reads.
   */
  const nightly: NightlyBuilds = {
    async supported() {
      return (await readAt(CI_FILE))?.includes("nightly") ?? false;
    },
    async get() {
      try {
        const found = await nightlySchedule();
        if (!found) return undefined;
        if (!found.active) return "off";
        // The list leaves schedules' variables out.
        const schedule = await gitlabJson<Schedule>(api, `${base}/pipeline_schedules/${found.id}`);
        const value = schedule.variables?.find((variable) => variable.key === NIGHTLY_VARIABLE)?.value;
        return value === "always" ? "always" : "changed";
      } catch (error) {
        if (error instanceof GitApiError && error.status === 403) return undefined;
        throw error;
      }
    },
    async set(mode: NightlyMode) {
      const found = await nightlySchedule().catch(notAllowed);
      if (!found) throw new UpdatesError("missing", "The site has no nightly schedule yet: turn on updates first.");
      const path = `${base}/pipeline_schedules/${found.id}`;
      await gitlabRequest(api, path, { method: "PUT", body: { active: mode !== "off" } }).catch(notAllowed);
      if (mode === "always") {
        const body = { key: NIGHTLY_VARIABLE, value: "always" };
        const updated = await gitlabRequest(api, `${path}/variables/${NIGHTLY_VARIABLE}`, {
          method: "PUT",
          body,
          allow: [404],
        }).catch(notAllowed);
        if (updated.status === 404) {
          await gitlabRequest(api, `${path}/variables`, { method: "POST", body }).catch(notAllowed);
        }
      } else if (mode === "changed") {
        await gitlabRequest(api, `${path}/variables/${NIGHTLY_VARIABLE}`, {
          method: "DELETE",
          allow: [404],
        }).catch(notAllowed);
      }
    },
  };

  return {
    async setup() {
      const setup = publishing(await readAt(CI_FILE));
      if (setup === "missing") return "missing";
      const keyed = setup === "keyed";
      try {
        const found = await schedules();
        // The nightly schedule, even where it's been turned off, which the nightly build setting does.
        const scheduled = found.some(
          (schedule) =>
            (schedule.ref === branch || schedule.ref === `refs/heads/${branch}`) &&
            (schedule.active || !schedule.description?.startsWith(SCHEDULED_BUILD_DESCRIPTION)),
        );
        if (!scheduled) return "needs-setup";
        if (keyed) {
          const [keys, variable, protections] = await Promise.all([
            publishingKeys(api, base),
            gitlabRequest(api, variablePath(base), { allow: [404] }),
            gitlabJson<ProtectedBranch[]>(api, `${base}/protected_branches?per_page=100`),
          ]);
          const pushing = keys.filter((key) => key.can_push);
          // The key's variable is protected, so only a protected branch's pipelines get it, and a key may push to
          // the branch only where a protection covering it (by name or wildcard) names it, which making the
          // protection again (as letting editors publish does on older GitLab) can leave out.
          const levels = protections
            .filter((protection) => protects(protection.name, branch))
            .flatMap((protection) => protection.push_access_levels ?? []);
          const named = pushing.some((key) => levels.some((level) => level.deploy_key_id === key.id));
          // Only the publish job's environment, on protected branches, and kept out of logs.
          const settings = variable.ok
            ? ((await variable.json()) as { protected?: boolean; masked?: boolean; environment_scope?: string })
            : undefined;
          const kept =
            settings?.protected === true &&
            settings.masked === true &&
            settings.environment_scope === PUBLISH_ENVIRONMENT;
          return pushing.length > 0 && named && kept ? "ready" : "needs-setup";
        }
        const settings = await gitlabJson<{ ci_push_repository_for_job_token_allowed?: boolean }>(api, base);
        return settings.ci_push_repository_for_job_token_allowed ? "ready" : "needs-setup";
      } catch (error) {
        // Developers can't see a project's schedules; they can still see what the last run did.
        if (error instanceof GitApiError && error.status === 403) return "needs-setup";
        throw error;
      }
    },

    async enable() {
      const setup = publishing(await readAt(CI_FILE));
      // Never lets job tokens push where the pipeline has no update job to need it: every job would get it.
      if (setup === "missing") throw new UpdatesError("missing", "The site's .gitlab-ci.yml has no update job.");
      if (setup === "keyed") await addPublishingKey(api, project, branch);
      else {
        await gitlabRequest(api, base, {
          method: "PUT",
          body: { ci_push_repository_for_job_token_allowed: true },
        }).catch(notAllowed);
      }
      if (!(await nightlySchedule().catch(notAllowed))) {
        await gitlabRequest(api, `${base}/pipeline_schedules`, {
          method: "POST",
          body: {
            description: "Rebuild the site and install Goodfellow's fixes each night",
            ref: branch,
            cron: NIGHTLY,
            cron_timezone: "UTC",
            active: true,
          },
        }).catch(notAllowed);
      }
    },

    async lastRun(): Promise<UpdateRun | undefined> {
      const pipelines = await gitlabJson<Pipeline[]>(
        api,
        `${base}/pipelines?${new URLSearchParams({ ref: branch, per_page: "20" })}`,
      );
      for (const pipeline of pipelines) {
        if (pipeline.source !== "schedule" && pipeline.source !== "api") continue;
        const run = { date: pipeline.created_at, detailsUrl: pipeline.web_url };
        if (["created", "pending", "running", "waiting_for_resource", "preparing"].includes(pipeline.status)) {
          return { state: "running", ...run };
        }
        const jobs = await gitlabJson<Array<{ id: number; name: string; status?: string }>>(
          api,
          `${base}/pipelines/${pipeline.id}/jobs?per_page=100`,
        );
        // The prepare job, or, in pipelines from before it, the job named, or an `update` job where Cloudflare
        // Pages builds the site.
        const job =
          jobs.find((candidate) => candidate.name === PREPARE_JOB) ??
          jobs.find((candidate) => candidate.name === jobName || candidate.name === "update");
        if (!job) continue;
        const response = await gitlabRequest(api, `${base}/jobs/${job.id}/trace`, { allow: [403, 404] });
        const result = response.ok ? findUpdateResult(await response.text()) : undefined;
        // A pipeline started for something else, which didn't update.
        if (!result) continue;
        // The prepare job only commits the update; the publish job after it publishes it, or doesn't.
        const publish = jobs.find((candidate) => candidate.name === PUBLISH_JOB);
        const changed = result.state === "updated" || Boolean(result.nextjs && !result.nextjs.waits);
        if (changed && publish && publish.status !== "success") return { state: "failed", ...run };
        return { state: result.state, result, ...run };
      }
      return undefined;
    },

    async start(target) {
      // Hosts such as GitLab expand $VARIABLES in what they're sent, so only a release's name or kind is.
      if (!isUpdateTarget(target)) throw new Error("That isn't a release to update to.");
      await gitlabRequest(api, `${base}/pipeline`, {
        method: "POST",
        body: { ref: branch, variables: [{ key: "GOODFELLOW_UPDATE", variable_type: "env_var", value: target }] },
      }).catch(notAllowed);
    },

    nightly,

    async rebuild() {
      // A pipeline that isn't scheduled and has no update to install only builds the site.
      await gitlabRequest(api, `${base}/pipeline`, {
        method: "POST",
        body: { ref: branch, variables: [{ key: "GOODFELLOW_REBUILD", variable_type: "env_var", value: "true" }] },
      }).catch(notAllowed);
    },
  };
}

function noAccess(error: unknown): boolean {
  return error instanceof GitApiError && (error.status === 403 || error.status === 404);
}

export interface CodeUpdatesOptions {
  api: ApiOptions;
  /** The code project's path. */
  project: string;
  webUrl: string;
  /** The code project's files on a branch, read at its newest commit. */
  open: (branch: string) => Pick<GitBackend, "revision" | "readAt" | "history">;
}

/**
 * The nightly update of a site whose content is kept in a project of its own,
 * which runs in the code project's `update` job. The sign-in needs to see the
 * code project too; where it can't, `setup()` says `no-access`.
 */
export function gitlabCodeUpdates(options: CodeUpdatesOptions): SiteUpdates {
  const { api, project } = options;
  let branch: Promise<string> | undefined;
  const liveBranch = () => {
    branch ??= gitlabJson<{ default_branch: string }>(api, `/projects/${encodeURIComponent(project)}`).then(
      (found) => found.default_branch,
    );
    branch.catch(() => {
      branch = undefined;
    });
    return branch;
  };
  /** The code project at its newest commit, read again each time, since updates change it. */
  const files = async () => options.open(await liveBranch());
  /** A file as it is now: its setup files are outside the folders backends list, so they're read at the newest commit. */
  const readNow = async (path: string) => {
    const backend = await files();
    return backend.readAt(path, await backend.revision());
  };
  const updates = async () => gitlabUpdates(api, project, await liveBranch(), readNow, "update");
  const code: CodeRepository = {
    repo: project,
    webUrl: `${options.webUrl}/${project}`,
    read: readNow,
    history: async (path, history) => (await files()).history(path, history),
    readAt: async (path, revision) => (await files()).readAt(path, revision),
  };
  return {
    code,
    async setup() {
      try {
        return await (await updates()).setup();
      } catch (error) {
        if (noAccess(error)) return "no-access";
        throw error;
      }
    },
    async enable() {
      await (await updates()).enable?.();
    },
    async lastRun() {
      try {
        return await (await updates()).lastRun();
      } catch (error) {
        if (noAccess(error)) return undefined;
        throw error;
      }
    },
    async start(target) {
      await (await updates()).start(target);
    },
    async rebuild() {
      await (await updates()).rebuild?.();
    },
  };
}
