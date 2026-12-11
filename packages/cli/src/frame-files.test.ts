import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sendFrameFile } from "./frame-files.js";

/** What a frame's file answers: whether it was answered at all, its status, and its text where it's sent. */
async function sent(
  folder: string,
  name: string,
): Promise<{ answered: boolean; status: number; body?: string; headers: Record<string, unknown> }> {
  let status = 200;
  let body: string | undefined;
  const headers: Record<string, unknown> = {};
  const res = {
    setHeader(header: string, value: unknown) {
      headers[header.toLowerCase()] = value;
    },
    writeHead(code: number) {
      status = code;
      return res;
    },
    end(data?: Buffer) {
      body = data?.toString();
      return res;
    },
  };
  const answered = await sendFrameFile(
    { method: "GET" } as IncomingMessage,
    res as unknown as ServerResponse,
    folder,
    join(folder, ...name.split("/")),
  );
  return { answered, status, ...(body !== undefined && { body }), headers };
}

describe("sendFrameFile", () => {
  it("sends only what a frame's folder may hold, whatever the latest build left", async () => {
    const folder = await mkdtemp(join(tmpdir(), "goodfellow-frame-"));
    try {
      await writeFile(join(folder, "index.html"), "<!doctype html><title>Frame</title>");
      await writeFile(join(folder, "editor.js"), "run();");
      // What a build that stopped at its check leaves: a page a module brought, and a script that starts as one.
      await writeFile(join(folder, "help-Ab12Cd34.html"), "<script>steal()</script>");
      await writeFile(join(folder, "page-Ab12Cd34.js"), "<html><script>steal()</script>");
      expect(await sent(folder, "index.html")).toMatchObject({
        answered: true,
        status: 200,
        body: "<!doctype html><title>Frame</title>",
      });
      expect(await sent(folder, "editor.js")).toMatchObject({ answered: true, status: 200, body: "run();" });
      expect(await sent(folder, "help-Ab12Cd34.html")).toMatchObject({ answered: true, status: 404 });
      expect(await sent(folder, "page-Ab12Cd34.js")).toMatchObject({ answered: true, status: 404 });
      // A file that isn't there is the next middleware's.
      expect((await sent(folder, "missing.js")).answered).toBe(false);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("sends frames' files sandboxed, as hosts do, typed whatever the case of their names", async () => {
    const folder = await mkdtemp(join(tmpdir(), "goodfellow-frame-"));
    try {
      await writeFile(join(folder, "EDITOR.JS"), "run();");
      const { headers } = await sent(folder, "EDITOR.JS");
      expect(headers["content-security-policy"]).toEqual([
        "object-src 'none'; base-uri 'self'",
        "sandbox allow-scripts; frame-ancestors 'self'",
      ]);
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["content-type"]).toBe("text/javascript; charset=utf-8");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("sends nothing outside the frame's folder, by its path or by a link in it", async () => {
    const root = await mkdtemp(join(tmpdir(), "goodfellow-frame-"));
    try {
      const folder = join(root, "admin", "editor");
      await mkdir(folder, { recursive: true });
      await writeFile(join(root, "editor-manifest.json"), "{}");
      await writeFile(join(root, "secret.js"), "TOKEN");
      await symlink(join(root, "secret.js"), join(folder, "linked.js"));
      expect((await sent(folder, "../../editor-manifest.json")).answered).toBe(false);
      expect((await sent(folder, "linked.js")).answered).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
