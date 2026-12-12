import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudflareSiteHeaders } from "@goodfellow-cms/core";
import { afterEach, describe, expect, it } from "vitest";
import { preview } from "./preview.js";

const servers: { close: () => void }[] = [];
const folders: string[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) server.close();
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function start(network = false, files: (dist: string, root: string) => Promise<void> = async () => {}) {
  const root = await mkdtemp(join(tmpdir(), "goodfellow-preview-"));
  folders.push(root);
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist", "index.html"), "<p>Not published yet</p>");
  await files(join(root, "dist"), root);
  const server = await preview({ root, port: 0, network });
  servers.push(server);
  return (server.address() as AddressInfo).port;
}

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** What the preview answers a request from this computer. */
function ask(port: number, path: string, method = "GET"): Promise<Answer> {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path, method }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        body += chunk;
      });
      res.on("end", () => done({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", fail);
    req.end();
  });
}

/** The status a request to this computer's preview gets, sent with `host` as the name it asked for. */
function status(port: number, host: string): Promise<number> {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path: "/", headers: { host } }, (res) => {
      res.resume();
      done(res.statusCode ?? 0);
    });
    req.on("error", fail);
    req.end();
  });
}

describe("goodfellow preview", () => {
  it("answers this computer's names, and no other site's that points at it", async () => {
    const port = await start();
    expect(await status(port, `localhost:${port}`)).toBe(200);
    expect(await status(port, `127.0.0.1:${port}`)).toBe(200);
    expect(await status(port, `rebind.attacker.example:${port}`)).toBe(403);
  });

  it("answers this computer's IP addresses when shared with the network, and still no other site's name", async () => {
    const port = await start(true);
    expect(await status(port, `192.168.1.20:${port}`)).toBe(200);
    // The developer's own browser can still be pointed at it by a website's name, network or not.
    expect(await status(port, `rebind.attacker.example:${port}`)).toBe(403);
  });

  it("listens only on this computer unless shared with the network", async () => {
    const root = await mkdtemp(join(tmpdir(), "goodfellow-preview-"));
    folders.push(root);
    const server = await preview({ root, port: 0 });
    servers.push(server);
    expect((server.address() as AddressInfo).address).toBe("127.0.0.1");
  });

  it("sends files with the build's header rules, and SVGs sandboxed", async () => {
    const port = await start(false, async (dist) => {
      await writeFile(join(dist, "_headers"), cloudflareSiteHeaders("/"));
      await mkdir(join(dist, "media"));
      await writeFile(join(dist, "media", "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
      await writeFile(join(dist, "media", "Logo.SVG"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
      // One of the site's own pages, which its guard sends from an admin address to the Site address, unsandboxed.
      await writeFile(join(dist, "page.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
      await mkdir(join(dist, "admin", "editor"), { recursive: true });
      await writeFile(join(dist, "admin", "index.html"), "<p>Admin</p>");
      await writeFile(join(dist, "admin", "editor", "index.html"), "<p>Frame</p>");
    });
    const svg = await ask(port, "/media/logo.svg");
    expect(svg.headers["x-content-type-options"]).toBe("nosniff");
    expect(svg.headers["content-security-policy"]).toContain("sandbox");
    expect((await ask(port, "/media/Logo.SVG")).headers["content-security-policy"]).toContain("sandbox");
    expect((await ask(port, "/page.svg")).headers["content-security-policy"]).not.toContain("sandbox");
    // The admin panel's page, with or without the slash, and its frames under it, as the host's rules say.
    for (const path of ["/admin", "/admin/"]) {
      const admin = await ask(port, path);
      expect(admin.body).toBe("<p>Admin</p>");
      expect(admin.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(admin.headers["cross-origin-opener-policy"]).toBe("same-origin");
    }
    const frame = await ask(port, "/admin/editor/");
    expect(frame.headers["content-security-policy"]).toBe("sandbox allow-scripts; frame-ancestors 'self'");
    expect(frame.headers["cross-origin-opener-policy"]).toBeUndefined();
    // Every file says what it is, without a _headers file too.
    expect((await ask(port, "/")).headers["x-content-type-options"]).toBe("nosniff");
  });

  it("serves nothing outside the build's folder, through a link in it or beside it", async () => {
    const port = await start(false, async (dist, root) => {
      await writeFile(join(root, ".env.local"), "SECRET=1");
      await symlink(join(root, ".env.local"), join(dist, "secret.txt"));
      // What `/` would be as a page of its own, beside the build's folder, not in it.
      await writeFile(join(root, "dist.html"), "<p>Outside</p>");
    });
    const linked = await ask(port, "/secret.txt");
    expect(linked.status).toBe(404);
    expect(linked.body).not.toContain("SECRET");
    await rm(join(folders.at(-1) ?? "", "dist", "index.html"));
    const home = await ask(port, "/");
    expect(home.status).toBe(404);
    expect(home.body).not.toContain("Outside");
  });

  it("answers only reading, and HEAD without the file", async () => {
    const port = await start();
    expect((await ask(port, "/", "POST")).status).toBe(405);
    const head = await ask(port, "/", "HEAD");
    expect(head.status).toBe(200);
    expect(head.body).toBe("");
  });
});
