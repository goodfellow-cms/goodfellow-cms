import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { parseEnv } from "node:util";
import {
  CALENDARS_DIR,
  ConflictError,
  ContentError,
  type ContentSource,
  type ContentStore,
  calendarFiles,
  FEEDS_DIR,
  type FileChange,
  feedFiles,
  type GoodfellowPlugin,
  loadSiteContent,
  type PluginTaskRequest,
  pluginId,
  reservedTaskInputProblem,
  type SiteContent,
  sealTaskAnswer,
  shownContent,
  type TaskAnswer,
  taskRequestProblem,
} from "./index.js";
import { InvalidPathError } from "./node-local-files.js";
import { runPluginTask, taskSecretsFrom } from "./node-plugins.js";

/** Where the development server exposes the local backend. The admin panel's local store calls these endpoints. */
export const DEV_API_PREFIX = "/__goodfellow/api";

/** Every request must send this header. Browsers won't send custom headers cross-site without a CORS preflight, which this API never approves. */
export const DEV_API_HEADER = "x-goodfellow-request";

/** Room for a save with uploads, which are sent as base64 (a third larger than the files). */
const MAX_BODY_BYTES = 80 * 1024 * 1024;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new RangeError("Request too large.");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** A change as sent over JSON, where an upload's bytes are base64. */
function toFileChange(value: unknown): FileChange | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const change = value as Record<string, unknown>;
  if (typeof change.path !== "string") return undefined;
  if (change.delete === true) return { path: change.path, delete: true };
  if (typeof change.content === "string") return { path: change.path, content: change.content };
  if (typeof change.base64 === "string")
    return { path: change.path, bytes: new Uint8Array(Buffer.from(change.base64, "base64")) };
  return undefined;
}

export interface DevApiOptions {
  /**
   * Whether to accept a request that says it comes from `origin`. By default
   * only this server's own address is, but a server behind a proxy (such as
   * Next.js's development server) sees a different address in `host`.
   */
  trustOrigin?: (origin: string, host: string | undefined) => boolean;
  /**
   * Addresses besides this computer's names and IP addresses that the server
   * answers at, as Vite's `server.allowedHosts` names them (`.example.org`
   * for its subdomains too), or `true` for any. Others are refused, so a
   * website whose name has been pointed at this computer can't use the API.
   */
  allowedHosts?: readonly string[] | true;
  /** The built block registry to serve at `registry/<name>.json`, for the admin panel's Blocks screen. */
  registryDir?: string;
  /**
   * Loads the site for the calendar files and feeds it serves, as builds
   * would: with its collections' sources read in, where its config names
   * any. `loadSiteContent()` by default.
   */
  load?: SiteLoader;
  /**
   * Runs plugins' tasks (`task`) on this computer, as the site's CI would,
   * with the secrets in the site's `.env.local` and this server's
   * environment: the site's root, its plugins, read from its config as it is
   * now, and which development server this is, for saying where secrets go.
   */
  tasks?: {
    root: string;
    plugins: () => Promise<readonly GoodfellowPlugin[]>;
    server: "goodfellow-dev" | "next-dev";
  };
}

/** Where tasks in the development servers get their secrets: the site's `.env.local`, read each time, which git ignores. */
export const DEV_SECRETS_FILE = ".env.local";

/** This server's environment with the site's `.env.local` over it, read as each task runs, so a change needs no restart. */
function devSecrets(root: string): Record<string, string> {
  let file: Record<string, string> = {};
  try {
    file = parseEnv(readFileSync(join(root, DEV_SECRETS_FILE), "utf8")) as Record<string, string>;
  } catch {
    // No file: the environment alone.
  }
  return taskSecretsFrom({ ...process.env, ...file });
}

/** Runs a plugin's task as `goodfellow task` does in the site's CI, answering with its sealed answer's text. */
async function runDevTask(tasks: NonNullable<DevApiOptions["tasks"]>, request: PluginTaskRequest): Promise<string> {
  let answer: TaskAnswer;
  try {
    const plugin = (await tasks.plugins()).find((candidate) => pluginId(candidate.name) === request.plugin);
    answer = plugin
      ? await runPluginTask({
          root: tasks.root,
          plugin,
          task: request.task,
          input: request.input,
          secrets: devSecrets(tasks.root),
          onRun: () => console.log(`  Running ${plugin.title}'s task "${request.task}"`),
        })
      : { ok: false, error: `The site has no plugin ${request.plugin}.` };
  } catch (error) {
    answer = { ok: false, error: `The site couldn't run the task: ${error instanceof Error ? error.message : error}` };
  }
  return JSON.stringify(await sealTaskAnswer(answer, request.key));
}

/** Serves a file of the built block registry: public, read-only files, so they need no checks. */
async function sendRegistryFile(res: ServerResponse, dir: string | undefined, name: string): Promise<void> {
  if (!dir || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/.test(name)) return send(res, 404, { error: "not-found" });
  try {
    const text = await readFile(join(dir, name), "utf8");
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(text);
  } catch {
    send(res, 404, { error: "not-found" });
  }
}

/**
 * Whether a development server may answer a request sent to `host`, as Vite
 * decides: this computer's names, IP addresses (which no website can take
 * over), and the hosts the developer allowed. A website whose name it
 * resolves to this computer (DNS rebinding) still sends its own name.
 */
export function isAllowedDevHost(host: string | undefined, allowed: readonly string[] | true = []): boolean {
  if (allowed === true) return true;
  if (!host) return false;
  let hostname: string;
  try {
    hostname = new URL(`http://${host}`).hostname;
  } catch {
    return false;
  }
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return true;
  if (hostname.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  return allowed.some((name) =>
    name.startsWith(".") ? hostname === name.slice(1) || hostname.endsWith(name) : hostname === name,
  );
}

function sameOrigin(origin: string, host: string | undefined): boolean {
  return origin === `http://${host}` || origin === `https://${host}`;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether both the page and the server's address are on this computer. A website that resolves its name to this computer still sends its own name. */
export function isLocalOrigin(origin: string, host: string | undefined): boolean {
  try {
    return (
      LOCAL_HOSTNAMES.has(new URL(origin).hostname) &&
      host !== undefined &&
      LOCAL_HOSTNAMES.has(new URL(`http://${host}`).hostname)
    );
  } catch {
    return false;
  }
}

/** Rejects requests that could come from another website: they must carry our header and, if they say where they're from, come from a trusted page. */
function isTrusted(req: IncomingMessage, trustOrigin: DevApiOptions["trustOrigin"] = sameOrigin): boolean {
  if (req.headers[DEV_API_HEADER] !== "1") return false;
  const origin = req.headers.origin;
  return origin === undefined || trustOrigin(origin, req.headers.host);
}

/** The files builds write besides pages, by the folder they're in, and what each kind is served as. */
const BUILD_FILES = [
  { dir: CALENDARS_DIR, extensions: [".ics"], files: calendarFiles },
  { dir: FEEDS_DIR, extensions: [".rss", ".atom"], files: feedFiles },
];

const BUILD_FILE_TYPES: Record<string, string> = {
  ".ics": "text/calendar; charset=utf-8",
  ".rss": "application/rss+xml; charset=utf-8",
  ".atom": "application/atom+xml; charset=utf-8",
};

/** The kind of build file an address is, under the site's other languages' codes (`/es/feeds/…`) too. */
function buildFileKind(pathname: string) {
  return BUILD_FILES.find(
    ({ dir, extensions }) =>
      new RegExp(`^(?:/[a-z0-9-]+)?/${dir}/`).test(pathname) &&
      extensions.some((extension) => pathname.endsWith(extension)),
  );
}

/** Loads the site from its files, as a server shows it: `loadSiteContent()`, or with its collections' sources too. */
export type SiteLoader = (source: ContentSource) => Promise<SiteContent>;

/**
 * Answers a request for one of the files builds write besides pages, the
 * calendar files (`/calendars/…`) and feeds (`/feeds/…`), each also under the
 * site's other languages' codes, from the site's content as it is now. Says
 * whether the address was one. With `onError`, a file that can't be made,
 * such as when a collection's source can't be read, answers 500 and is said
 * there, on the developer's computer, never in the answer; without it, the
 * failure is thrown.
 */
export async function sendBuildFile(
  source: ContentSource,
  pathname: string,
  res: ServerResponse,
  load: SiteLoader = (files) => loadSiteContent(files),
  onError?: (message: string) => void,
): Promise<boolean> {
  const kind = buildFileKind(pathname);
  if (!kind) return false;
  let file: { path: string; content: string } | undefined;
  try {
    // Loading the site, with what its sources give, and making its files, either of which can fail.
    const content = await load(source);
    file = kind.files(shownContent(content)).find((candidate) => candidate.path === pathname);
  } catch (error) {
    if (!onError) throw error;
    // A source can reject with anything, null included.
    onError(`${pathname} couldn't be made: ${error instanceof Error ? error.message : String(error)}`);
    res.statusCode = 500;
    // A content file's problem is the developer's own content, said in the answer too, as pages say theirs; what a
    // source or anything else says, which can name a database's address, stays on the computer.
    if (error instanceof ContentError) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(`${pathname} couldn't be made from the site's content: ${error.message}`);
    } else res.end();
    return true;
  }
  if (!file) {
    res.statusCode = 404;
    res.end();
    return true;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", BUILD_FILE_TYPES[pathname.slice(pathname.lastIndexOf("."))] ?? "text/plain");
  res.end(file.content);
  return true;
}

/**
 * Handles a request to the development API, or returns `false` if the URL
 * isn't one of its endpoints. Never mounted outside `goodfellow dev`.
 */
export async function handleDevApi(
  store: ContentStore,
  req: IncomingMessage,
  res: ServerResponse,
  options: DevApiOptions = {},
): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(req.url ?? "/", "http://localhost");
  } catch {
    // Not an address of its own, which whatever serves the request next answers.
    return false;
  }
  if (!url.pathname.startsWith(`${DEV_API_PREFIX}/`)) return false;
  // Without a trailing slash: Next.js redirects `/revision` to `/revision/` in sites with `trailingSlash`.
  const endpoint = url.pathname.slice(DEV_API_PREFIX.length + 1).replace(/\/+$/, "");
  if (!isAllowedDevHost(req.headers.host, options.allowedHosts)) {
    send(res, 403, { error: "forbidden" });
    return true;
  }

  if (req.method === "GET" && endpoint.startsWith("registry/")) {
    await sendRegistryFile(res, options.registryDir, endpoint.slice("registry/".length));
    return true;
  }
  // Calendar files and feeds are public, as they are on the built site: next dev rewrites /calendars/ and /feeds/ here.
  if (req.method === "GET" && buildFileKind(`/${endpoint}`)) {
    // A file that can't be made, such as when a collection's source can't be read, is said here, never in the answer.
    const sent = await sendBuildFile(store, `/${endpoint}`, res, options.load, (message) => console.error(message));
    if (!sent) send(res, 404, { error: "not-found" });
    return true;
  }
  if (!isTrusted(req, options.trustOrigin)) {
    send(res, 403, { error: "forbidden" });
    return true;
  }

  try {
    if (req.method === "GET" && endpoint === "revision") {
      send(res, 200, { revision: await store.revision() });
    } else if (req.method === "GET" && endpoint === "files") {
      send(res, 200, { files: await store.list(url.searchParams.get("dir") ?? "") });
    } else if (req.method === "GET" && endpoint === "file") {
      const path = url.searchParams.get("path") ?? "";
      if (url.searchParams.get("as") === "bytes") {
        const bytes = await store.readBytes(path);
        if (bytes === undefined) send(res, 404, { error: "not-found" });
        else send(res, 200, { base64: Buffer.from(bytes).toString("base64") });
      } else {
        const content = await store.read(path);
        if (content === undefined) send(res, 404, { error: "not-found" });
        else send(res, 200, { content });
      }
    } else if (req.method === "POST" && endpoint === "write") {
      if (!req.headers["content-type"]?.startsWith("application/json")) {
        send(res, 415, { error: "unsupported-media-type" });
        return true;
      }
      const body = (await readJson(req)) as Record<string, unknown>;
      const { message, expectedRevision } = body;
      const changes: Array<FileChange | undefined> | undefined = Array.isArray(body.changes)
        ? body.changes.map(toFileChange)
        : undefined;
      if (
        !changes?.every((change): change is FileChange => change !== undefined) ||
        typeof message !== "string" ||
        typeof expectedRevision !== "string"
      ) {
        send(res, 400, { error: "bad-request" });
        return true;
      }
      const result = await store.write(changes, { message, expectedRevision });
      // The message is the browser's, so nothing in it can move the terminal's cursor or change its colors.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it leaves out
      console.log(`  Saved: ${message.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")}`);
      send(res, 200, result);
    } else if (req.method === "GET" && endpoint === "task") {
      send(res, 200, {
        supported: options.tasks !== undefined,
        ...(options.tasks && { place: { kind: options.tasks.server } }),
      });
    } else if (req.method === "POST" && endpoint === "task" && options.tasks) {
      if (!req.headers["content-type"]?.startsWith("application/json")) {
        send(res, 415, { error: "unsupported-media-type" });
        return true;
      }
      const request = (await readJson(req)) as PluginTaskRequest;
      const problem =
        typeof request === "object" && request !== null
          ? (taskRequestProblem(request) ?? reservedTaskInputProblem(request.input))
          : "That isn't a task's request.";
      if (problem) send(res, 400, { error: "bad-request", message: problem });
      else send(res, 200, { result: await runDevTask(options.tasks, request) });
    } else {
      send(res, 404, { error: "not-found" });
    }
  } catch (error) {
    if (error instanceof ConflictError) send(res, 409, { error: "conflict" });
    else if (error instanceof InvalidPathError) send(res, 400, { error: "invalid-path", message: error.message });
    else if (error instanceof SyntaxError || error instanceof RangeError) send(res, 400, { error: "bad-request" });
    else {
      console.error(error);
      send(res, 500, { error: "server-error", message: (error as Error).message });
    }
  }
  return true;
}
