import {
  assertContentChanges,
  type BuildProblem,
  branchDrafts,
  buildStepFor,
  ConflictError,
  type DeployStatus,
  DraftError,
  type DraftHost,
  EDITABLE_FOLDERS,
  encodeBase64Bytes,
  type FileChange,
  type FileVersion,
  findBuildCause,
  GitApiError,
  type GitBackend,
  type GitUser,
  type HistoryOptions,
  isCommitId,
  isPlainPath,
  LOCKFILE_JOB,
  type PagesDomains,
  PartlyPublishedError,
  type PluginTasks,
  REBUILD_JOB,
  type RepositoryVisibility,
  type RevisionFiles,
  type ScheduledBuilds,
  SignInError,
  type SiteDrafts,
  type SiteEditors,
  type SiteUpdates,
  type WriteOptions,
} from "@goodfellow-cms/core";
import { type ApiOptions, gitlabJson, gitlabRequest } from "./api.js";
import { gitlabEditors } from "./editors.js";
import { gitlabPages } from "./pages.js";
import { gitlabScheduledBuilds } from "./scheduled-builds.js";
import { type GitLabTasksOptions, gitlabTasks } from "./tasks.js";
import { gitlabCodeUpdates, gitlabUpdates } from "./updates.js";

const PAGE_SIZE = 100;
/** The most files GitLab's compare lists, by default. */
const COMPARE_FILES_LIMIT = 1000;

/** How many pages of drafts' branches and merge requests are read: a thousand of each. */
const REVIEW_PAGES = 10;

/** How many files one GraphQL request reads. */
const GRAPHQL_BATCH = 50;

/** The color and section codes in GitLab's job logs. */
const ANSI_CODES = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*[A-Za-z]`, "g");

export interface GitLabBackendOptions {
  api: ApiOptions;
  project: string;
  branch: string;
  user: GitUser;
  onSignOut: () => void;
  /** Who commits name as their author, where that isn't the token's owner, as on a full-stack site's server. */
  author?: { name: string; email: string };
  /** The commit reads see until `revision()` is next called, as a full-stack site's server reads what a browser loaded. */
  revision?: string;
  /** How plugins' tasks wait for their answers; tests pass short waits. */
  tasks?: GitLabTasksOptions;
  /** The project holds only the site's content, with its code in a project of its own (`GitBackend.contentOnly`). */
  contentOnly?: boolean;
  /** The code project, for a project that holds only content, where the site's updates run. */
  code?: { project: string; webUrl: string };
  /** What's read at each commit, shared with the backends of the project's other branches (drafts), since commits never change. */
  caches?: GitLabCaches;
}

/** Path → blob id for the editable files at each commit, and each blob's text, by id. */
interface GitLabCaches {
  trees: Map<string, Promise<Map<string, string>>>;
  blobs: Map<string, Promise<string>>;
}

/** Git's id for a file's contents (the SHA-1 of `blob <size>\0` and them), as GitLab's tree lists it. */
async function gitBlobId(bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const data = new Uint8Array(header.length + bytes.length);
  data.set(header);
  data.set(bytes, header.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", data));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The files under a folder of a tree, in order. */
/** A commit's status: a job of its pipeline, or what another host, such as Vercel or Cloudflare Pages, reports. */
interface CommitStatus {
  name?: string;
  status: string;
  target_url?: string | null;
}

/**
 * Whether a status says when the site is live. A job that only asks another
 * host to rebuild the site doesn't, and nor do the nightly update and the
 * job that writes the lockfile where Cloudflare builds the site, which run
 * on the newest commit too.
 */
function builds(status: CommitStatus): boolean {
  return status.name !== REBUILD_JOB && status.name !== "update" && status.name !== LOCKFILE_JOB;
}

function listFrom(tree: Map<string, string>, dir: string): string[] {
  const prefix = `${dir}/`;
  return [...tree.keys()].filter((path) => path.startsWith(prefix)).sort();
}

/**
 * The site's files on GitLab. Reads come from the commit `revision()` last
 * returned. Saves are single commits; each changed file carries the commit it
 * was last changed in, so GitLab refuses to overwrite anyone else's edits.
 */
/**
 * A file's path as one part of GitLab's address. `encodeURIComponent()` keeps
 * `.` and `..`, which would reach another of GitLab's addresses, so a path that
 * isn't plain is refused.
 */
function filePart(path: string): string {
  if (!isPlainPath(path)) throw new GitApiError(400, "That isn't a file's path.");
  return encodeURIComponent(path);
}

export class GitLabBackend implements GitBackend {
  readonly user: GitUser;
  readonly pages: PagesDomains;
  readonly editors: SiteEditors;
  /** Absent where the project holds only content: the update job runs where the code is. */
  readonly updates?: SiteUpdates;
  readonly drafts: SiteDrafts;
  readonly scheduledBuilds: ScheduledBuilds;
  readonly tasks: PluginTasks;
  readonly contentOnly: boolean;
  private readonly options: GitLabBackendOptions;
  private readonly api: ApiOptions;
  private readonly project: string;
  private readonly branch: string;
  private readonly onSignOut: () => void;
  private pinned?: string;
  private readonly caches: GitLabCaches;
  private readonly trees: GitLabCaches["trees"];
  private readonly blobs: GitLabCaches["blobs"];

  constructor(options: GitLabBackendOptions) {
    this.options = options;
    this.api = options.api;
    this.project = encodeURIComponent(options.project);
    this.branch = options.branch;
    this.user = options.user;
    this.onSignOut = options.onSignOut;
    this.pinned = options.revision;
    this.caches = options.caches ?? { trees: new Map(), blobs: new Map() };
    this.trees = this.caches.trees;
    this.blobs = this.caches.blobs;
    this.pages = gitlabPages(this.api, options.project);
    this.editors = gitlabEditors(this.api, options.project, this.branch, this.user.login);
    this.contentOnly = options.contentOnly === true;
    // Its setup files are outside the folders the backend lists, so they're read directly.
    if (!this.contentOnly) {
      this.updates = gitlabUpdates(this.api, options.project, this.branch, async (path) =>
        this.readAt(path, this.pinned ?? (await this.revision())),
      );
    } else if (options.code) {
      const code = options.code;
      this.updates = gitlabCodeUpdates({
        api: this.api,
        project: code.project,
        webUrl: code.webUrl,
        open: (branch) =>
          new GitLabBackend({ api: this.api, project: code.project, branch, user: this.user, onSignOut: () => {} }),
      });
    }
    this.drafts = branchDrafts(this, this.draftHost());
    // Pipeline schedules run this project's pipeline, which builds the site, where the content is kept apart too.
    this.scheduledBuilds = gitlabScheduledBuilds(this.api, options.project, this.branch, async () =>
      this.readAt(".gitlab-ci.yml", this.pinned ?? (await this.revision())),
    );
    this.tasks = gitlabTasks(
      this.api,
      options.project,
      this.branch,
      async () => this.readAt(".gitlab-ci.yml", this.pinned ?? (await this.revision())),
      options.tasks,
    );
  }

  async repositoryVisibility(): Promise<RepositoryVisibility> {
    const { visibility } = await gitlabJson<{ visibility?: string }>(this.api, `/projects/${this.project}`);
    return visibility === "public" || visibility === "internal" ? visibility : "private";
  }

  /** Drafts on branches of the project, with merge requests for review. */
  private draftHost(): DraftHost {
    const project = `/projects/${this.project}`;
    // Merge requests from forks can use a draft's branch name too, so only the project's own are drafts' reviews.
    const own = (request: { source_project_id?: number; target_project_id?: number }) =>
      request.source_project_id !== undefined && request.source_project_id === request.target_project_id;
    // Every page, since other projects' merge requests can fill the first.
    const openRequests = async (branch: string) =>
      (
        await this.everyPage<{ iid: number; web_url: string; source_project_id?: number; target_project_id?: number }>(
          `${project}/merge_requests?${new URLSearchParams({ source_branch: branch, state: "opened" })}`,
        )
      ).filter(own);
    /**
     * Asks people to review a merge request, by their usernames. GitLab's free
     * plan takes one reviewer, so where it refuses them all, the first is asked.
     */
    const askReviewers = async (iid: number, usernames: readonly string[]) => {
      const ids: number[] = [];
      for (const username of usernames) {
        const [found] = await gitlabJson<Array<{ id: number }>>(
          this.api,
          `/users?${new URLSearchParams({ username })}`,
        ).catch(() => []);
        if (found) ids.push(found.id);
      }
      for (const reviewerIds of ids.length > 1 ? [ids, ids.slice(0, 1)] : [ids]) {
        if (reviewerIds.length === 0) return;
        const response = await gitlabRequest(this.api, `${project}/merge_requests/${iid}`, {
          method: "PUT",
          body: { reviewer_ids: reviewerIds },
          allow: [400, 403, 404, 422],
        });
        if (response.ok) return;
      }
    };
    return {
      liveBranch: this.branch,
      branchStore: (branch) => new GitLabBackend({ ...this.options, branch, caches: this.caches }),
      createBranch: async (branch, revision) => {
        const response = await gitlabRequest(
          this.api,
          this.repo(`/branches?${new URLSearchParams({ branch, ref: revision })}`),
          { method: "POST", allow: [400] },
        );
        if (response.status === 400) throw new DraftError("exists", `There's already a draft called ${branch}.`);
      },
      deleteBranch: async (branch) => {
        await gitlabRequest(this.api, this.repo(`/branches/${encodeURIComponent(branch)}`), {
          method: "DELETE",
          allow: [404],
        });
      },
      mergeBase: async (branch) => {
        const query = new URLSearchParams();
        query.append("refs[]", this.branch);
        query.append("refs[]", branch);
        const response = await gitlabRequest(this.api, this.repo(`/merge_base?${query}`), { allow: [400, 404] });
        if (!response.ok) throw new DraftError("not-found", `There's no draft ${branch}.`);
        return ((await response.json()) as { id: string }).id;
      },
      listBranches: async (prefix) => {
        const query = new URLSearchParams({ search: `^${prefix}` });
        const branches = await this.everyPage<{ name: string }>(this.repo(`/branches?${query}`));
        return branches.map((found) => found.name).filter((name) => name.startsWith(prefix));
      },
      openReview: async ({ branch, title, description, reviewers = [] }) => {
        const response = await gitlabRequest(this.api, `${project}/merge_requests`, {
          method: "POST",
          body: { source_branch: branch, target_branch: this.branch, title, description, remove_source_branch: true },
          allow: [403, 404, 409],
        });
        let review: { iid: number; web_url: string } | undefined;
        if (response.ok) review = (await response.json()) as { iid: number; web_url: string };
        else if (response.status !== 409) {
          throw new DraftError("no-reviews", "This sign-in can't open merge requests on the site's project.");
        } else {
          // One is open already: give its address.
          [review] = await openRequests(branch);
          if (!review) throw new GitApiError(409, "GitLab couldn't open the merge request.");
        }
        await askReviewers(review.iid, reviewers);
        return { url: review.web_url };
      },
      listReviews: async (prefix) => {
        const requests = await this.everyPage<{
          source_branch: string;
          web_url: string;
          title: string;
          source_project_id?: number;
          target_project_id?: number;
        }>(`${project}/merge_requests?state=opened`);
        return requests
          .filter((request) => own(request) && request.source_branch.startsWith(prefix))
          .map((request) => ({ branch: request.source_branch, url: request.web_url, title: request.title }));
      },
      // GitLab keeps a merge request open when its branch is deleted, so it's closed first.
      closeReview: async (branch) => {
        for (const request of await openRequests(branch)) {
          await gitlabRequest(this.api, `${project}/merge_requests/${request.iid}`, {
            method: "PUT",
            body: { state_event: "close" },
            allow: [403, 404],
          });
        }
      },
    };
  }

  private repo(path: string): string {
    return `/projects/${this.project}/repository${path}`;
  }

  async revision(): Promise<string> {
    this.pinned = await this.head();
    return this.pinned;
  }

  latestRevision(): Promise<string> {
    return this.head();
  }

  /** The branch's latest commit, without moving the revision reads are pinned to. */
  private async head(): Promise<string> {
    const branch = await gitlabJson<{ commit: { id: string } }>(
      this.api,
      this.repo(`/branches/${encodeURIComponent(this.branch)}`),
    );
    return branch.commit.id;
  }

  /** Every item of one of GitLab's lists, page by page, up to `REVIEW_PAGES` pages. */
  private async everyPage<T>(path: string): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; page <= REVIEW_PAGES; page++) {
      const found = await gitlabJson<T[]>(this.api, `${path}&per_page=${PAGE_SIZE}&page=${page}`);
      items.push(...found);
      if (found.length < PAGE_SIZE) break;
    }
    return items;
  }

  /** Every file in one folder at a commit, page by page. */
  private async listFolder(sha: string, dir: string): Promise<Array<[string, string]>> {
    const files: Array<[string, string]> = [];
    for (let page = 1; ; page++) {
      const query = new URLSearchParams({
        ref: sha,
        path: dir,
        recursive: "true",
        per_page: String(PAGE_SIZE),
        page: String(page),
      });
      const response = await gitlabRequest(this.api, this.repo(`/tree?${query}`), { allow: [404] });
      if (response.status === 404) return files;
      const entries = (await response.json()) as Array<{ id: string; type: string; path: string }>;
      for (const entry of entries) if (entry.type === "blob") files.push([entry.path, entry.id]);
      if (entries.length < PAGE_SIZE) return files;
    }
  }

  /** Path → blob id for the editable files at a commit. Commits never change, so this is cached. */
  private tree(sha: string): Promise<Map<string, string>> {
    let tree = this.trees.get(sha);
    if (!tree) {
      tree = Promise.all(EDITABLE_FOLDERS.map((folder) => this.listFolder(sha, folder))).then(
        (folders) => new Map(folders.flat()),
      );
      tree.catch(() => this.trees.delete(sha));
      this.trees.set(sha, tree);
    }
    return tree;
  }

  private async currentTree(): Promise<Map<string, string>> {
    return this.tree(this.pinned ?? (await this.revision()));
  }

  async read(path: string): Promise<string | undefined> {
    return this.readFrom(await this.currentTree(), path);
  }

  private readFrom(tree: Map<string, string>, path: string): Promise<string | undefined> {
    const sha = tree.get(path);
    if (!sha) return Promise.resolve(undefined);
    let blob = this.blobs.get(sha);
    if (!blob) {
      blob = gitlabRequest(this.api, this.repo(`/blobs/${sha}/raw`)).then((response) => response.text());
      blob.catch(() => this.blobs.delete(sha));
      this.blobs.set(sha, blob);
    }
    return blob;
  }

  /** Reads many text files in a few GraphQL requests rather than one request each. */
  async readFiles(paths: string[]): Promise<Map<string, string>> {
    const ref = this.pinned ?? (await this.revision());
    return this.readFilesFrom(ref, await this.tree(ref), paths);
  }

  private async readFilesFrom(ref: string, tree: Map<string, string>, paths: string[]): Promise<Map<string, string>> {
    const wanted = paths.filter((path) => tree.has(path));
    const fetch = wanted.filter((path) => !this.blobs.has(tree.get(path) ?? ""));
    for (let start = 0; start < fetch.length; start += GRAPHQL_BATCH) {
      const batch = fetch.slice(start, start + GRAPHQL_BATCH);
      // GitLab's GraphQL API is beside its REST API, at /api/graphql.
      const response = await gitlabJson<{
        data?: {
          project?: { repository?: { blobs?: { nodes?: Array<{ path: string; rawTextBlob: string | null }> } } };
        };
      }>(this.api, "/../graphql", {
        method: "POST",
        body: {
          query: `query ($project: ID!, $ref: String!, $paths: [String!]!) {
  project(fullPath: $project) { repository { blobs(ref: $ref, paths: $paths) { nodes { path rawTextBlob } } } }
}`,
          variables: { project: decodeURIComponent(this.project), ref, paths: batch },
        },
      });
      for (const node of response.data?.project?.repository?.blobs?.nodes ?? []) {
        const sha = tree.get(node.path);
        // GitLab leaves out the text of large files; those are read one by one below.
        if (sha && typeof node.rawTextBlob === "string") this.blobs.set(sha, Promise.resolve(node.rawTextBlob));
      }
    }
    const result = new Map<string, string>();
    for (const path of wanted) {
      const text = await this.readFrom(tree, path);
      if (text !== undefined) result.set(path, text);
    }
    return result;
  }

  async readBytes(path: string): Promise<Uint8Array | undefined> {
    return this.bytesFrom(await this.currentTree(), path);
  }

  private async bytesFrom(tree: Map<string, string>, path: string): Promise<Uint8Array | undefined> {
    const sha = tree.get(path);
    if (!sha) return undefined;
    const response = await gitlabRequest(this.api, this.repo(`/blobs/${sha}/raw`));
    return new Uint8Array(await response.arrayBuffer());
  }

  async list(dir: string): Promise<string[]> {
    return listFrom(await this.currentTree(), dir);
  }

  filesAt(revision: string): RevisionFiles {
    return {
      read: async (path) => this.readFrom(await this.tree(revision), path),
      readFiles: async (paths) => this.readFilesFrom(revision, await this.tree(revision), paths),
      readBytes: async (path) => this.bytesFrom(await this.tree(revision), path),
      list: async (dir) => listFrom(await this.tree(revision), dir),
    };
  }

  /** GitLab's tree doesn't say how large files are, so they're asked for with GraphQL, in batches. */
  async fileSizes(dir: string): Promise<Map<string, number>> {
    const paths = await this.list(dir);
    const ref = this.pinned ?? (await this.revision());
    const sizes = new Map<string, number>();
    for (let start = 0; start < paths.length; start += GRAPHQL_BATCH) {
      const response = await gitlabJson<{
        data?: { project?: { repository?: { blobs?: { nodes?: Array<{ path: string; size: string | number }> } } } };
      }>(this.api, "/../graphql", {
        method: "POST",
        body: {
          query: `query ($project: ID!, $ref: String!, $paths: [String!]!) {
  project(fullPath: $project) { repository { blobs(ref: $ref, paths: $paths) { nodes { path size } } } }
}`,
          variables: {
            project: decodeURIComponent(this.project),
            ref,
            paths: paths.slice(start, start + GRAPHQL_BATCH),
          },
        },
      });
      for (const node of response.data?.project?.repository?.blobs?.nodes ?? []) {
        const size = Number(node.size);
        if (Number.isFinite(size)) sizes.set(node.path, size);
      }
    }
    return sizes;
  }

  private async lastCommitFor(path: string, ref: string): Promise<string> {
    const file = await gitlabJson<{ last_commit_id: string }>(
      this.api,
      this.repo(`/files/${filePart(path)}?${new URLSearchParams({ ref })}`),
    );
    return file.last_commit_id;
  }

  /** Whether a file exists at a commit: from the cached tree in the editable folders, and from GitLab elsewhere, such as the config. */
  private async existsAt(tree: Map<string, string>, path: string, ref: string): Promise<boolean> {
    if (EDITABLE_FOLDERS.some((folder) => path.startsWith(`${folder}/`))) return tree.has(path);
    return this.lastCommitFor(path, ref).then(
      () => true,
      (error: unknown) => {
        if (error instanceof GitApiError && error.status === 404) return false;
        throw error;
      },
    );
  }

  async write(changes: FileChange[], { message, expectedRevision }: WriteOptions): Promise<{ revision: string }> {
    // Only paths written one way: `./.gitlab-ci.yml` or `content/../x` could reach a file no check saw.
    if (changes.some((change) => !isPlainPath(change.path))) throw new GitApiError(400, "That isn't a file's path.");
    if (this.contentOnly) assertContentChanges(changes);
    // GitLab has no "only if the branch hasn't moved" option, so check first, and again once committed. The
    // per-file last_commit_id below still protects the files being saved from races.
    // The branch's newest commit, leaving the revision reads are pinned to where it is when it has moved.
    if ((await this.head()) !== expectedRevision) throw new ConflictError();

    const existing = await this.tree(expectedRevision);
    const actions = await Promise.all(
      changes.map(async (change) => {
        const exists = await this.existsAt(existing, change.path, expectedRevision);
        if ("delete" in change) {
          return exists
            ? {
                action: "delete",
                file_path: change.path,
                last_commit_id: await this.lastCommitFor(change.path, expectedRevision),
              }
            : undefined;
        }
        // Uploads such as images are sent as base64; text as it is, so commits stay readable.
        const content =
          "bytes" in change
            ? { content: encodeBase64Bytes(change.bytes), encoding: "base64" }
            : { content: change.content };
        return exists
          ? {
              action: "update",
              file_path: change.path,
              ...content,
              last_commit_id: await this.lastCommitFor(change.path, expectedRevision),
            }
          : { action: "create", file_path: change.path, ...content };
      }),
    );
    const toApply = actions.filter((action) => action !== undefined);
    if (toApply.length === 0) return { revision: expectedRevision };

    let commit: { id: string; parent_ids?: string[] };
    try {
      commit = await gitlabJson<{ id: string; parent_ids?: string[] }>(this.api, this.repo("/commits"), {
        method: "POST",
        body: {
          branch: this.branch,
          commit_message: message,
          actions: toApply,
          ...(this.options.author && {
            author_name: this.options.author.name,
            author_email: this.options.author.email,
          }),
        },
      });
    } catch (error) {
      return this.refused(error, expectedRevision);
    }
    // Someone else's commit landed between the check above and this one, and this save was checked against
    // the site before it. Like a host that can commit "only if the branch hasn't moved", it goes back, so
    // it's checked again against the site as it is now, and so does a save whose parent can't be read. GitLab
    // can't refuse such a commit as GitHub's `expectedHeadOid` and Bitbucket's `parents` do, so for that moment
    // the branch has it, which may start a deploy, and keeps it and its revert in its history.
    const parents =
      commit.parent_ids ??
      (await gitlabJson<{ parent_ids?: string[] }>(this.api, this.repo(`/commits/${commit.id}`)).then(
        (found) => found.parent_ids,
        () => undefined,
      ));
    if (parents?.length !== 1 || parents[0] !== expectedRevision) {
      await this.undo(commit.id, message);
      throw new ConflictError();
    }
    this.pinned = commit.id;
    // Straight on top of the commit listed, its files are that listing with these changes, so the next
    // save, such as Claude's next change to a draft, needn't list every folder and read the files again.
    await this.carryTree(existing, commit.id, changes).catch(() => {});
    return { revision: commit.id };
  }

  /**
   * Reverts a commit of this backend's that landed on a newer revision than the one it was checked against. GitLab's
   * revert takes no author, so the revert is the token's account's, even where the commit was an editor's.
   */
  private async undo(revision: string, message: string): Promise<void> {
    try {
      await gitlabJson(this.api, this.repo(`/commits/${revision}/revert`), {
        method: "POST",
        body: { branch: this.branch },
      });
    } catch (error) {
      // Where GitLab made the revert but its answer was lost, this still says the save was kept, and a full-stack
      // site's `onPublish` hears of it. That's accepted: it takes the revert landing and its answer being lost at
      // once, and the editor, told to check the site's history, finds the revert there; telling which commit a lost
      // revert made would mean searching the history for it.
      const summary = message.split("\n")[0];
      throw new PartlyPublishedError(
        `"${summary}" was saved on top of someone else's newer change, and GitLab wouldn't revert it (${
          error instanceof Error ? error.message : String(error)
        }). Check the site's history before saving again.`,
        revision,
      );
    }
  }

  /** The error to throw for a commit GitLab refused. */
  private async refused(error: unknown, expectedRevision: string): Promise<never> {
    if (!(error instanceof GitApiError)) throw error;
    if (error.status === 403) throw new SignInError("cant-publish", "This GitLab account can't publish to the site.");
    // A file changed or appeared since the editor loaded, or the branch moved.
    const fileConflict = error.status === 400 && /already exists|changed since/i.test(error.message);
    // The branch as it is now, leaving reads where the editor loaded them, as the check before does.
    if (fileConflict || (await this.head()) !== expectedRevision) throw new ConflictError();
    throw error;
  }

  /** Lists `revision`'s editable files as `before`'s with `changes` made, keeping the text written. */
  private async carryTree(before: Map<string, string>, revision: string, changes: FileChange[]): Promise<void> {
    if (this.trees.has(revision) || !globalThis.crypto?.subtle) return;
    const tree = new Map(before);
    for (const change of changes) {
      if (!EDITABLE_FOLDERS.some((folder) => change.path.startsWith(`${folder}/`))) continue;
      if ("delete" in change) {
        tree.delete(change.path);
        continue;
      }
      const bytes = "bytes" in change ? change.bytes : new TextEncoder().encode(change.content);
      const id = await gitBlobId(bytes);
      tree.set(change.path, id);
      if ("content" in change && !this.blobs.has(id)) this.blobs.set(id, Promise.resolve(change.content));
    }
    this.trees.set(revision, Promise.resolve(tree));
  }

  async history(path: string, { page = 1, perPage = 20 }: HistoryOptions = {}): Promise<FileVersion[]> {
    const query = new URLSearchParams({
      ref_name: this.pinned ?? (await this.revision()),
      path,
      per_page: String(perPage),
      page: String(page),
    });
    const commits = await gitlabJson<
      Array<{ id: string; title: string; author_name?: string; authored_date?: string; committed_date?: string }>
    >(this.api, this.repo(`/commits?${query}`));
    return commits.map((commit) => ({
      revision: commit.id,
      date: commit.authored_date ?? commit.committed_date ?? "",
      author: commit.author_name || undefined,
      message: commit.title,
    }));
  }

  async readAt(path: string, revision: string): Promise<string | undefined> {
    const response = await gitlabRequest(
      this.api,
      this.repo(`/files/${filePart(path)}/raw?${new URLSearchParams({ ref: revision })}`),
      { allow: [404] },
    );
    return response.ok ? response.text() : undefined;
  }

  async changedPaths(from: string, to: string): Promise<string[]> {
    const comparison = await gitlabJson<{ diffs?: Array<{ old_path: string; new_path: string }> }>(
      this.api,
      this.repo(`/compare?${new URLSearchParams({ from, to, straight: "true" })}`),
    );
    const diffs = comparison.diffs ?? [];
    // GitLab lists at most its diff limit's files (1,000 by default): past that, some changes would be missing.
    if (diffs.length >= COMPARE_FILES_LIMIT) {
      throw new GitApiError(0, `More files changed between ${from} and ${to} than GitLab lists.`);
    }
    return [...new Set(diffs.flatMap((diff) => [diff.old_path, diff.new_path]))];
  }

  /**
   * Reads the commit's pipeline and external statuses (GitLab Pages jobs, or
   * Vercel or Cloudflare Pages). Before any exist, the site counts as building
   * if it has pipelines, or if the host reported on the commit before.
   */
  async deployStatus(revision: string): Promise<DeployStatus> {
    // Only a commit's id goes in the address, since a name could hold `/` or `..`.
    if (!isCommitId(revision)) return { state: "unknown" };
    try {
      const all = await this.statuses(revision);
      const statuses = all.filter(builds);
      if (all.length > 0 && statuses.length === 0) return { state: "unknown" };
      if (statuses.length === 0) {
        const pipelines = await gitlabJson<unknown[]>(this.api, `/projects/${this.project}/pipelines?per_page=1`);
        if (pipelines.length > 0) return { state: "building" };
        // Cloudflare reports a build a little after the commit, so one it reported on the commit before is coming.
        const { parent_ids: parents = [] } = await gitlabJson<{ parent_ids?: string[] }>(
          this.api,
          this.repo(`/commits/${revision}`),
        );
        const before = parents[0] ? (await this.statuses(parents[0])).filter(builds) : [];
        return { state: before.length > 0 ? "building" : "unknown" };
      }
      const failed =
        statuses.find((status) => status.status === "failed") ??
        statuses.find((status) => status.status === "canceled");
      if (failed?.status === "canceled") {
        // A newer publish cancels a build that's still running (the Pages job is interruptible), and its own
        // build includes this commit.
        const head = await this.head();
        if (head !== revision) return this.deployStatus(head);
      }
      if (failed) {
        const problem = await this.jobProblem(revision).catch(() => undefined);
        return { state: "failed", detailsUrl: failed.target_url ?? undefined, ...(problem && { problem }) };
      }
      if (statuses.every((status) => status.status === "success" || status.status === "skipped")) {
        return { state: "live", detailsUrl: statuses[0]?.target_url ?? undefined };
      }
      return { state: "building", detailsUrl: statuses[0]?.target_url ?? undefined };
    } catch (error) {
      if (error instanceof GitApiError) return { state: "unknown" };
      throw error;
    }
  }

  private statuses(revision: string) {
    return gitlabJson<CommitStatus[]>(this.api, this.repo(`/commits/${revision}/statuses`));
  }

  /** Why a commit's pipeline failed: the failed job's reason, and its log for which command failed and why. */
  private async jobProblem(revision: string): Promise<BuildProblem | undefined> {
    const [pipeline] = await gitlabJson<Array<{ id: number }>>(
      this.api,
      `/projects/${this.project}/pipelines?${new URLSearchParams({ sha: revision, per_page: "1" })}`,
    );
    if (!pipeline) return undefined;
    const jobs = await gitlabJson<Array<{ id: number; name: string; status: string; failure_reason?: string }>>(
      this.api,
      `/projects/${this.project}/pipelines/${pipeline.id}/jobs?per_page=100`,
    );
    const failed = jobs.find((job) => job.status === "failed");
    if (!failed) return undefined;
    const reason = failed.failure_reason ?? "";
    const detail = `${failed.name}: ${reason}`;
    if (reason === "ci_quota_exceeded") return { step: "not-started", detail };
    if (/runner_system|stuck_or_timeout|scheduler|api_failure|data_integrity|job_execution_timeout/.test(reason)) {
      return { step: "host", detail };
    }
    if (failed.name === "pages:deploy") return { step: "deploy", detail };
    const response = await gitlabRequest(this.api, `/projects/${this.project}/jobs/${failed.id}/trace`, {
      allow: [403, 404],
    });
    const trace = response.ok ? await response.text() : "";
    const cause = findBuildCause(trace);
    // The command that was running when the job failed: GitLab logs each one on a line starting with "$ ".
    const command = trace
      .split("\n")
      .map((line) => line.replace(ANSI_CODES, "").replace(/^.*\r/, ""))
      .filter((line) => line.startsWith("$ "))
      .at(-1);
    const step: BuildProblem["step"] = cause ? "build" : ((command ? buildStepFor(command) : undefined) ?? "build");
    return { step, detail, ...(cause && { cause }) };
  }

  signOut(): void {
    this.onSignOut();
  }
}
