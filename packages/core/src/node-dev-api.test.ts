import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, request, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type CollectionSources, withSourcedCollections } from "./content/collection-sources.js";
import { ContentError } from "./content/errors.js";
import { loadSiteContent } from "./content/load.js";
import {
  DEV_API_PREFIX,
  handleDevApi,
  isAllowedDevHost,
  isLocalOrigin,
  type SiteLoader,
  sendBuildFile,
} from "./node-dev-api.js";
import { localFileStore } from "./node-local-files.js";
import { newTaskRequestId, openTaskAnswer, taskKeys } from "./plugin-tasks.js";
import { definePlugin } from "./plugins.js";

/**
 * Tests that start servers and Node processes, each of which can take seconds
 * to start on Windows while many tests run at once, so a test can take a minute.
 */
const NODE_TIMEOUT = 180_000;

describe("handleDevApi", () => {
  it("leaves an address it can't read to whatever answers next, rather than failing", async () => {
    const store = localFileStore(await mkdtemp(join(tmpdir(), "goodfellow-dev-api-")));
    const req = { method: "GET", url: "//[", headers: { host: "localhost" } } as unknown as IncomingMessage;
    await expect(handleDevApi(store, req, {} as ServerResponse)).resolves.toBe(false);
  });
});

describe("handleDevApi's feeds", { timeout: NODE_TIMEOUT }, () => {
  it("are made from the site as its loader gives it, so a collection's source's items are in them", async () => {
    const root = await mkdtemp(join(tmpdir(), "goodfellow-feeds-"));
    const file = (path: string, value: unknown) =>
      mkdir(join(root, path, ".."), { recursive: true }).then(() => writeFile(join(root, path), JSON.stringify(value)));
    await file("content/site.json", { version: 1, title: "Works", url: "https://example.org" });
    await file("content/collections/jobs/_collection.json", {
      version: 1,
      name: "Jobs",
      entryName: "Job",
      path: "/jobs/{slug}",
      fields: [
        { name: "title", label: "Title", type: "text" },
        { name: "posted", label: "Posted", type: "date" },
      ],
    });
    await file("content/collections/jobs/old-file.json", {
      version: 1,
      fields: { title: "From a file", posted: "2026-01-01" },
    });
    const sources: CollectionSources = {
      jobs: { items: async () => [{ slug: "welder", fields: { title: "Welder", posted: "2026-11-02" } }] },
    };
    const load: SiteLoader = async (files) =>
      withSourcedCollections(await loadSiteContent(files, { sourced: ["jobs"] }), sources);
    const store = localFileStore(root);
    const server = createServer(async (req, res) => {
      const plain = req.url?.startsWith("/plain");
      if (plain) req.url = req.url?.slice("/plain".length);
      if (!(await handleDevApi(store, req, res, plain ? {} : { load }))) res.writeHead(418).end();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const rss = await (await fetch(`${origin}${DEV_API_PREFIX}/feeds/jobs.rss`)).text();
      expect(rss).toContain("Welder");
      expect(rss).not.toContain("From a file");
      // Without a loader, the site's files.
      expect(await (await fetch(`${origin}/plain${DEV_API_PREFIX}/feeds/jobs.rss`)).text()).toContain("From a file");
      // A source that can't be read, and never has been, answers 500, saying why only on this computer, never with
      // the files it replaces.
      sources.jobs = {
        items: async () => {
          throw new Error("The database didn't answer.");
        },
      };
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const failed = await fetch(`${origin}${DEV_API_PREFIX}/feeds/jobs.rss`);
        expect(failed.status).toBe(500);
        expect(await failed.text()).not.toContain("database");
        expect(error).toHaveBeenCalledWith(expect.stringContaining("The database didn't answer."));
      } finally {
        error.mockRestore();
      }
    } finally {
      await new Promise((done) => server.close(done));
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("sendBuildFile", () => {
  const failing: SiteLoader = async () => {
    throw new Error("The database didn't answer.");
  };
  const answer = () => {
    const res = {
      statusCode: 200,
      ended: false,
      end() {
        res.ended = true;
      },
    };
    return res;
  };
  const files = { read: async () => undefined, list: async () => [] };

  it("answers a file that can't be made with a failure, said only where it's asked to", async () => {
    const res = answer();
    const said: string[] = [];
    const sent = await sendBuildFile(files, "/feeds/jobs.rss", res as never, failing, (message) => said.push(message));
    expect(sent).toBe(true);
    expect(res).toMatchObject({ statusCode: 500, ended: true });
    expect(said).toEqual(["/feeds/jobs.rss couldn't be made: The database didn't answer."]);
    // Whatever a source rejects with, null too, is said, and the request still answered.
    const nothing = answer();
    const rejecting = () => Promise.reject(null);
    await sendBuildFile(files, "/feeds/jobs.rss", nothing as never, rejecting, (message) => said.push(message));
    expect(nothing).toMatchObject({ statusCode: 500, ended: true });
    expect(said.at(-1)).toBe("/feeds/jobs.rss couldn't be made: null");
    // Without anywhere to say it, the failure is the caller's.
    await expect(sendBuildFile(files, "/feeds/jobs.rss", answer() as never, failing)).rejects.toThrow("database");
  });

  it("says a content file's problem in the answer, and nothing else a failure says", async () => {
    const answered = () => {
      const res = {
        statusCode: 200,
        body: "",
        setHeader() {},
        end(body?: string) {
          res.body = body ?? "";
        },
      };
      return res;
    };
    const broken: SiteLoader = async () => {
      throw new ContentError([{ file: "content/pages/about.json", message: "has no title" }]);
    };
    const res = answered();
    await sendBuildFile(files, "/feeds/jobs.rss", res as never, broken, () => {});
    expect(res).toMatchObject({ statusCode: 500 });
    expect(res.body).toContain("content/pages/about.json: has no title");
    // What a source said stays on the computer.
    const secret: SiteLoader = async () => {
      throw new Error("postgres://user:hunter2@db.example/jobs refused");
    };
    const quiet = answered();
    await sendBuildFile(files, "/feeds/jobs.rss", quiet as never, secret, () => {});
    expect(quiet).toMatchObject({ statusCode: 500, body: "" });
  });

  it("answers a failure where the site loads but its file can't be made from it, rather than throw", async () => {
    // A site the feeds can't be made from: what's loaded has no settings to read.
    const unusable: SiteLoader = async () => ({ collections: [{ id: "jobs" }] }) as never;
    const res = answer();
    const said: string[] = [];
    expect(await sendBuildFile(files, "/feeds/jobs.rss", res as never, unusable, (message) => said.push(message))).toBe(
      true,
    );
    expect(res).toMatchObject({ statusCode: 500, ended: true });
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^\/feeds\/jobs\.rss couldn't be made: /);
  });

  it("leaves other addresses alone, without loading the site", async () => {
    const load = vi.fn(failing);
    const res = answer();
    expect(await sendBuildFile(files, "/news.html", res as never, load, () => {})).toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(res).toMatchObject({ statusCode: 200, ended: false });
  });
});

describe("handleDevApi", { timeout: NODE_TIMEOUT }, () => {
  let root: string;
  let server: Server;
  let base: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "goodfellow-api-"));
    const store = localFileStore(root);
    const registryDir = join(root, "registry");
    await mkdir(registryDir);
    await writeFile(join(registryDir, "shadcn-faq.json"), '{"name":"shadcn-faq"}');
    server = createServer(async (req, res) => {
      if (!(await handleDevApi(store, req, res, { registryDir }))) res.writeHead(418).end();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}${DEV_API_PREFIX}`;
  });

  afterAll(async () => {
    await new Promise((done) => server.close(done));
    await rm(root, { recursive: true, force: true });
  });

  const headers = { "x-goodfellow-request": "1" };
  const json = { ...headers, "content-type": "application/json" };

  it("serves the block registry, and nothing else from its folder's surroundings", async () => {
    const response = await fetch(`${base}/registry/shadcn-faq.json`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: "shadcn-faq" });
    expect((await fetch(`${base}/registry/missing.json`)).status).toBe(404);
    expect((await fetch(`${base}/registry/..%2Fpackage.json`)).status).toBe(404);
  });

  it("ignores other URLs", async () => {
    expect((await fetch(base.replace(DEV_API_PREFIX, "/about"))).status).toBe(418);
  });

  it("uploads files as base64 and reads their bytes back", async () => {
    const { revision } = await (await fetch(`${base}/revision`, { headers })).json();
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00]);
    const write = await fetch(`${base}/write`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        changes: [{ path: "public/media/dot.png", base64: bytes.toString("base64") }],
        message: "Upload",
        expectedRevision: revision,
      }),
    });
    expect(write.status).toBe(200);
    expect(await readFile(join(root, "public/media/dot.png"))).toEqual(bytes);
    const read = await (await fetch(`${base}/file?path=public/media/dot.png&as=bytes`, { headers })).json();
    expect(Buffer.from(read.base64, "base64")).toEqual(bytes);
  });

  it("reads, writes, and lists files", async () => {
    const { revision } = await (await fetch(`${base}/revision`, { headers })).json();
    const write = await fetch(`${base}/write`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        changes: [{ path: "content/site.json", content: "{}" }],
        message: "Save",
        expectedRevision: revision,
      }),
    });
    expect(write.status).toBe(200);
    expect(await (await fetch(`${base}/file?path=content/site.json`, { headers })).json()).toEqual({ content: "{}" });
    expect(await (await fetch(`${base}/files?dir=content`, { headers })).json()).toEqual({
      files: ["content/site.json"],
    });
    expect((await fetch(`${base}/file?path=content/missing.json`, { headers })).status).toBe(404);
  });

  it("answers with or without a trailing slash, which Next.js adds", async () => {
    expect((await fetch(`${base}/revision/`, { headers })).status).toBe(200);
    expect(await (await fetch(`${base}/files/?dir=content`, { headers })).json()).toEqual({
      files: ["content/site.json"],
    });
  });

  it("answers 409 when the site changed since the given revision", async () => {
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        changes: [{ path: "content/x.json", content: "{}" }],
        message: "Stale",
        expectedRevision: "old",
      }),
    });
    expect(response.status).toBe(409);
  });

  it("refuses requests other websites could send", async () => {
    expect((await fetch(`${base}/revision`)).status).toBe(403);
    expect((await fetch(`${base}/revision`, { headers: { ...headers, origin: "https://evil.example" } })).status).toBe(
      403,
    );
    const plainText = await fetch(`${base}/write`, {
      method: "POST",
      headers: { ...headers, "content-type": "text/plain" },
      body: "{}",
    });
    expect(plainText.status).toBe(415);
  });

  it("refuses a website whose name has been pointed at this computer, even from its own pages", async () => {
    // What a page at http://rebound.example:<port> sends once its name resolves to 127.0.0.1.
    const url = new URL(`${base}/revision`);
    const status = await new Promise<number | undefined>((done, fail) => {
      const host = `rebound.example:${url.port}`;
      request(url, { headers: { ...headers, host, origin: `http://${host}` } }, (response) => {
        response.resume();
        done(response.statusCode);
      })
        .on("error", fail)
        .end();
    });
    expect(status).toBe(403);
  });

  it("refuses files outside content/ and public/media/, and malformed saves", async () => {
    expect((await fetch(`${base}/file?path=package.json`, { headers })).status).toBe(400);
    const bad = await fetch(`${base}/write`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ changes: "nope" }),
    });
    expect(bad.status).toBe(400);
    const notJson = await fetch(`${base}/write`, { method: "POST", headers: json, body: "{ nope" });
    expect(notJson.status).toBe(400);
  });
});

describe("isLocalOrigin", () => {
  it("trusts pages on this computer, whatever their port", () => {
    expect(isLocalOrigin("http://localhost:3000", "localhost:4399")).toBe(true);
    expect(isLocalOrigin("http://127.0.0.1:3000", "127.0.0.1:4399")).toBe(true);
  });

  it("doesn't trust other websites, even ones whose name points at this computer", () => {
    expect(isLocalOrigin("https://evil.example", "localhost:4399")).toBe(false);
    expect(isLocalOrigin("http://localhost:3000", "evil.example:3000")).toBe(false);
    expect(isLocalOrigin("not a url", "localhost")).toBe(false);
  });
});

describe("handleDevApi's plugins' tasks", { timeout: NODE_TIMEOUT }, () => {
  let root: string;
  let server: Server;
  let base: string;
  const plugin = definePlugin({
    name: "goodfellow-plugin-storage",
    title: "Storage",
    permissions: { secrets: ["STORAGE_KEY"] },
    tasks: [{ id: "sign", module: "./plugins/storage/sign.mjs" }],
  });

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "goodfellow-api-tasks-"));
    await mkdir(join(root, "plugins/storage"), { recursive: true });
    await writeFile(join(root, "package.json"), "{}");
    await writeFile(
      join(root, "plugins/storage/sign.mjs"),
      "export default (input, context) => ({ input, key: context.secrets.STORAGE_KEY ?? null });\n",
    );
    const store = localFileStore(root);
    server = createServer(async (req, res) => {
      const tasks = { root, plugins: async () => [plugin], server: "goodfellow-dev" as const };
      if (!(await handleDevApi(store, req, res, { tasks }))) res.writeHead(418).end();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}${DEV_API_PREFIX}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await rm(root, { recursive: true, force: true });
  });

  const json = { "x-goodfellow-request": "1", "content-type": "application/json" };

  it("run on this computer, with the server's environment as secrets, answering sealed to the request's key", async () => {
    expect(await (await fetch(`${base}/task/`, { headers: json })).json()).toEqual({
      supported: true,
      place: { kind: "goodfellow-dev" },
    });
    const keys = await taskKeys();
    const request = {
      id: newTaskRequestId(),
      plugin: "goodfellow-plugin-storage",
      task: "sign",
      input: '{"files":["/media/a.mp4"]}',
      key: keys.publicKey,
    };
    // The site's .env.local, read as the task runs, as developers keep secrets on their computers.
    await writeFile(join(root, ".env.local"), "STORAGE_KEY=local key\n");
    try {
      const response = await fetch(`${base}/task/`, { method: "POST", headers: json, body: JSON.stringify(request) });
      const { result } = (await response.json()) as { result: string };
      expect(await openTaskAnswer(result, keys.privateKey)).toEqual({
        ok: true,
        output: { input: { files: ["/media/a.mp4"] }, key: "local key" },
      });
    } finally {
      await rm(join(root, ".env.local"));
    }
    const bad = await fetch(`${base}/task/`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ ...request, key: "{}" }),
    });
    expect(bad.status).toBe(400);
    // An input that reads as a full-stack site's server's, which Goodfellow keeps for itself.
    const reserved = await fetch(`${base}/task/`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ ...request, input: JSON.stringify({ goodfellowServer: { input: 1 } }) }),
    });
    expect(reserved.status).toBe(400);
  });
});

describe("isAllowedDevHost", () => {
  it("allows this computer's names and IP addresses, and the hosts the developer allowed", () => {
    for (const host of ["localhost:4321", "127.0.0.1:4321", "[::1]:4321", "192.168.1.20:4321", "site.localhost:4321"]) {
      expect(isAllowedDevHost(host), host).toBe(true);
    }
    expect(isAllowedDevHost("dev.example.org", ["dev.example.org"])).toBe(true);
    expect(isAllowedDevHost("a.example.org:4321", [".example.org"])).toBe(true);
    expect(isAllowedDevHost("anything.example", true)).toBe(true);
  });

  it("refuses other names, which any website could point at this computer", () => {
    expect(isAllowedDevHost("rebound.example:4321")).toBe(false);
    expect(isAllowedDevHost("example.org.evil.example", [".example.org"])).toBe(false);
    expect(isAllowedDevHost(undefined)).toBe(false);
  });
});
