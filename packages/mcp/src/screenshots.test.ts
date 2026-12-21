import { existsSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";
import { ToolError } from "./content.js";
import { pictureProxy } from "./picture-proxy.js";
import { browserEnvironment, browserSaid, localScreenshots, pictureMayLoad, sandboxFailed } from "./screenshots.js";

describe("screenshots", () => {
  it("passes on what the browser said when it closed, without Playwright's own lines", () => {
    const message = [
      "page.screenshot: Target page, context or browser has been closed",
      "Browser logs:",
      "",
      "<launching> C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe --headless --disable-gpu",
      "<launched> pid=4120",
      "[pid=4120][err] [4120:1027/093001.101:ERROR:gpu_process_host.cc(991)] GPU process exited unexpectedly",
      "[pid=4120][err] [4120:1027/093001.205:FATAL:gpu_data_manager_impl_private.cc(415)] GPU process isn't usable. Goodbye.",
      "Call log:",
      `${String.fromCharCode(27)}[2m  - taking page screenshot${String.fromCharCode(27)}[22m`,
    ].join("\n");
    expect(browserSaid(message)).toBe(
      "[4120:1027/093001.101:ERROR:gpu_process_host.cc(991)] GPU process exited unexpectedly / [4120:1027/093001.205:FATAL:gpu_data_manager_impl_private.cc(415)] GPU process isn't usable. Goodbye.",
    );
    expect(browserSaid("page.goto: net::ERR_ABORTED")).toBe("");
  });
});

describe("sandboxFailed", () => {
  it("knows Chrome's sandbox failures, and not every message that names a sandbox", () => {
    expect(
      sandboxFailed("[0101/000000.000:FATAL:zygote_host_impl_linux.cc(127)] No usable sandbox! Update your kernel"),
    ).toBe("sandbox");
    expect(
      sandboxFailed(
        "Failed to move to new namespace: PID namespaces supported, but failed: errno = Operation not permitted",
      ),
    ).toBe("sandbox");
    expect(sandboxFailed("browserType.launch: Executable doesn't exist at /opt/chrome --no-sandbox")).toBeUndefined();
    expect(
      sandboxFailed(
        "[1:1:FATAL:zygote_host_impl_linux.cc(128)] Running as root without --no-sandbox is not supported.",
      ),
    ).toBe("root");
  });
});

describe("browserEnvironment", () => {
  it("leaves the connector's sign-ins and other credentials out of the browser's environment", () => {
    expect(
      browserEnvironment({
        PATH: "/usr/bin",
        HOME: "/home/olive",
        DISPLAY: ":0",
        GOODFELLOW_GITHUB_TOKEN: "ghp_x",
        GOODFELLOW_SITE: "https://parish.example",
        GITLAB_TOKEN: "x",
        AWS_SECRET_ACCESS_KEY: "x",
        ANTHROPIC_API_KEY: "x",
        NPM_AUTH: "x",
        DATABASE_URL: "postgres://user:pass@db/site",
        REDIS_URL: "redis://cache",
        HTTPS_PROXY: "http://user:pass@proxy:8080",
        GH_PAT: "x",
        PRIVATE_KEY_PEM: "x",
        LC_ALL: "en_US.UTF-8",
        SystemRoot: "C:\\Windows",
        EMPTY: undefined,
      }),
    ).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/olive",
      DISPLAY: ":0",
      LC_ALL: "en_US.UTF-8",
      SystemRoot: "C:\\Windows",
    });
  });
});

describe("pictureMayLoad", () => {
  const site = new URL("http://localhost:4321/about");
  const may = (address: string, method?: string) => pictureMayLoad(new URL(address), site, method);
  it("loads the site's own pages and public https addresses, and nothing on this computer or its network", () => {
    expect(may("http://localhost:4321/media/a.png")).toBe(true);
    expect(may("https://fonts.googleapis.com/css2")).toBe(true);
    expect(may("data:image/png;base64,AA")).toBe(true);
    for (const address of [
      "http://example.com/",
      "http://localhost:3000/",
      "https://127.0.0.1/",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.1/",
      "https://[::1]/",
      "https://[::ffff:127.0.0.1]/",
      "file:///etc/passwd",
    ]) {
      expect(may(address), address).toBe(false);
    }
  });

  it("reads only what pages need from a development server's API, and never writes", () => {
    expect(may("http://localhost:4321/__goodfellow/api/editor/index.html")).toBe(true);
    expect(may("http://localhost:4321/__goodfellow/api/admin-site")).toBe(true);
    expect(may("http://localhost:4321/__goodfellow/api/es/feeds/news.rss")).toBe(true);
    expect(may("http://localhost:4321/__goodfellow/api/calendars/events.ics")).toBe(true);
    expect(may("http://localhost:4321/__goodfellow/api/files?dir=content")).toBe(false);
    expect(may("http://localhost:4321/__goodfellow/api/file?path=content/site.json")).toBe(false);
    expect(may("http://localhost:4321/__goodfellow/api/write", "POST")).toBe(false);
    expect(may("http://localhost:4321/__goodfellow/api/task", "POST")).toBe(false);
    expect(may("http://localhost:4321/__goodfellow/api/editor/index.html", "POST")).toBe(false);
    // However a development server would read the path: Next.js matches its rewrites without case.
    for (const address of [
      "http://localhost:4321/__GOODFELLOW/api/file?path=content/permissions.json",
      "http://localhost:4321/__goodfellow/API/files?dir=content",
      "http://localhost:4321/%5F%5Fgoodfellow/api/file?path=content/site.json",
      "http://localhost:4321/__goodfellow%2Fapi/file?path=content/site.json",
      "http://localhost:4321/__goodfellow//api//file?path=content/site.json",
      // Dot segments, however they're spelled, are read as a server reads them.
      "http://localhost:4321/__goodfellow/api/editor%2f..%2ffiles%2fcontent",
      "http://localhost:4321/__goodfellow/api/editor/%2e%2e/file?path=content/site.json",
      "http://localhost:4321/__goodfellow/api/editor/./../files?dir=content",
    ]) {
      expect(may(address), address).toBe(false);
    }
  });
});

const executablePath = (() => {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  try {
    const path = chromium.executablePath();
    return existsSync(path) ? path : undefined;
  } catch {
    return undefined;
  }
})();

// CI always has a browser, so there it's an error not to find one, never a reason to skip.
describe.runIf(executablePath || process.env.CI)("localScreenshots, in a browser", () => {
  /** A site on this computer whose pages are `pages`, recording every request it gets. */
  async function serve(
    pages: Record<string, (port: number) => { status?: number; headers?: Record<string, string>; body?: string }>,
  ) {
    const asked: string[] = [];
    const known = new Map(Object.entries(pages));
    const server = createServer((request, response) => {
      asked.push(`${request.method} ${request.headers.host} ${request.url}`);
      const answer = known.get(request.url ?? "");
      const page = typeof answer === "function" ? answer(port) : { status: 404 };
      response.writeHead(page.status ?? 200, { "content-type": "text/html", ...page.headers });
      response.end(page.body ?? "");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as AddressInfo).port;
    return { asked, port, close: () => new Promise((done) => server.close(done)) };
  }
  const screenshots = localScreenshots({ executablePath, sandbox: false });

  it("never lets a page write through a development server's API, from the page, a window it opens, or a service worker", async () => {
    const site = await serve({
      "/": () => ({
        body: `<p>Hello</p><script>
          fetch("/__goodfellow/api/write", { method: "POST", body: "{}" }).catch(() => {});
          fetch("/__goodfellow/api/files?dir=content").catch(() => {});
          const opened = window.open("about:blank");
          opened?.fetch?.("/__goodfellow/api/task", { method: "POST", body: "{}" }).catch(() => {});
          navigator.serviceWorker?.register("/sw.js").catch(() => {});
        </script>`,
      }),
      "/sw.js": () => ({
        headers: { "content-type": "text/javascript" },
        body: `fetch("/__goodfellow/api/write", { method: "POST", body: "{}" });`,
      }),
    });
    try {
      const png = await screenshots.take({ url: `http://127.0.0.1:${site.port}/`, width: 390 });
      expect([...png.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
      expect(site.asked.filter((line) => line.includes("/__goodfellow/api/"))).toEqual([]);
    } finally {
      await site.close();
    }
  });

  it("gives no picture of a page sent to another address on this computer, and never asks for it", async () => {
    const site = await serve({
      "/": (port) => ({ status: 302, headers: { location: `http://localhost:${port}/inside` } }),
      "/inside": () => ({ body: "<p>Only for this computer</p>" }),
    });
    try {
      await expect(screenshots.take({ url: `http://127.0.0.1:${site.port}/`, width: 390 })).rejects.toThrow(
        /localhost/,
      );
      expect(site.asked.filter((line) => line.includes("/inside"))).toEqual([]);
    } finally {
      await site.close();
    }
  });

  it("says why when an https address the page is sent to is refused", async () => {
    const site = await serve({
      "/": () => ({ status: 302, headers: { location: "https://10.0.0.1/inside" } }),
    });
    try {
      await expect(screenshots.take({ url: `http://127.0.0.1:${site.port}/`, width: 390 })).rejects.toThrow(
        /10\.0\.0\.1/,
      );
    } finally {
      await site.close();
    }
  });

  it("hands a draft only to the site's own preview page", async () => {
    const site = await serve({
      "/admin/": (port) => ({ status: 302, headers: { location: `http://localhost:${port}/elsewhere` } }),
      "/elsewhere": () => ({
        body: `<script>window.goodfellowPreview = async (request) => {
          await fetch("/took", { method: "POST", body: JSON.stringify(request) }).catch(() => {});
          return { ok: true };
        };</script>`,
      }),
    });
    try {
      await expect(
        screenshots.take({
          url: `http://127.0.0.1:${site.port}/admin/#/preview`,
          width: 390,
          preview: { files: { "content/pages/secret.json": "{}" }, path: "/" },
        }),
      ).rejects.toThrow(/localhost/);
      expect(site.asked.filter((line) => line.includes("/took") || line.includes("/elsewhere"))).toEqual([]);
    } finally {
      await site.close();
    }
  });
});

describe("pictureProxy", () => {
  /** What the proxy answers a CONNECT request for `target`: its status line. */
  async function connectTo(proxy: string, target: string): Promise<string> {
    const { port } = new URL(proxy);
    return new Promise((done, fail) => {
      const socket = connect(Number(port), "127.0.0.1", () => socket.write(`CONNECT ${target} HTTP/1.1\r\n\r\n`));
      socket.once("data", (data) => {
        done(data.toString().split("\r\n")[0] ?? "");
        socket.destroy();
      });
      socket.on("error", fail);
    });
  }

  it("connects only where every address a host resolves to is outside this computer and private networks", async () => {
    const listener = createServer();
    await new Promise<void>((done) => listener.listen(0, "127.0.0.1", done));
    const local = (listener.address() as AddressInfo).port;
    const lookups: Record<string, string[]> = {
      "rebind.example": ["192.168.1.10"],
      "half.example": ["93.184.215.14", "127.0.0.1"],
      "public.example": ["93.184.215.14"],
      "v6.example": ["fd00::1"],
    };
    const proxy = await pictureProxy(new URL(`http://127.0.0.1:${local}/`), {
      lookup: async (host) => lookups[host] ?? [],
    });
    try {
      for (const target of [
        "rebind.example:443",
        "half.example:443",
        "v6.example:443",
        "localhost:443",
        "10.0.0.1:443",
      ]) {
        expect(await connectTo(proxy.server, target), target).toMatch(/ 403 /);
      }
      // The site's own address is the one place on this computer it reaches.
      expect(await connectTo(proxy.server, `127.0.0.1:${local}`)).toMatch(/ 200 /);
      expect(await connectTo(proxy.server, `localhost:${local}`)).toMatch(/ 403 /);
      expect(await connectTo(proxy.server, "nowhere.example:443")).toMatch(/ 403 /);
    } finally {
      await proxy.close();
      await new Promise((done) => listener.close(done));
    }
  });

  it("refuses a site that leads to a private network, or to this computer unless it's written as this computer", async () => {
    const refused = [
      ["https://parish.example/", ["127.0.0.1"]],
      ["https://parish.example/", ["93.184.215.14", "10.0.0.1"]],
      ["https://parish.example/", ["fd00::1"]],
      ["http://10.0.0.5/", []],
      ["http://169.254.169.254/", []],
      ["http://[fd00::1]/", []],
      ["http://admin.localhost/", ["10.1.2.3"]],
      ["http://localhost/", ["127.0.0.1", "169.254.169.254"]],
    ] as const;
    for (const [address, at] of refused) {
      const host = new URL(address).hostname;
      const refusal = pictureProxy(new URL(address), { lookup: async () => [...at] });
      await expect(refusal, address).rejects.toThrow(ToolError);
      const loopbackName = host === "localhost" || host.endsWith(".localhost");
      await expect(refusal, address).rejects.toThrow(
        loopbackName
          ? `There's no picture: ${host} is a name for this computer, but it leads to an address that isn't this computer's.`
          : `There's no picture: ${host} leads to this computer`,
      );
    }
    for (const [address, at] of [
      ["https://parish.example/", ["93.184.215.14"]],
      ["http://localhost/", ["127.0.0.1", "::1"]],
      ["http://site.localhost/", ["127.0.0.1"]],
      ["http://127.0.0.1/", []],
      ["http://[::1]/", []],
    ] as const) {
      const proxy = await pictureProxy(new URL(address), { lookup: async () => [...at] });
      await proxy.close();
    }
  });

  it("gives up on a lookup of the site's name that outlasts the screenshot's time, before it listens", async () => {
    const started = Date.now();
    const stalled = pictureProxy(new URL("http://site.test/"), {
      lookup: () => new Promise<string[]>(() => {}),
      until: Date.now() + 100,
    });
    const settled = await Promise.race([
      stalled.then(
        () => "listening",
        () => "refused",
      ),
      new Promise((done) => setTimeout(() => done("still waiting"), 3_000)),
    ]);
    expect(settled).toBe("refused");
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("reaches the site where its name pointed as it started, and asks it only for what pictures may load", async () => {
    const asked: string[] = [];
    const site = createServer((request, response) => {
      asked.push(`${request.method} ${request.url}`);
      response.end("ok");
    });
    await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
    const port = (site.address() as AddressInfo).port;
    const address = new URL(`http://site.localhost:${port}/`);
    // The name points here as the proxy starts, and somewhere else afterwards.
    let at = ["127.0.0.1"];
    const proxy = await pictureProxy(address, {
      lookup: async (host) => (host === "site.localhost" ? at : []),
      mayLoad: (target, method) => pictureMayLoad(target, address, method),
    });
    at = ["10.0.0.1"];
    const through = (path: string, method = "GET") =>
      new Promise<number>((done, fail) => {
        const proxyPort = Number(new URL(proxy.server).port);
        const request = httpRequest(
          { host: "127.0.0.1", port: proxyPort, method, path: `http://site.localhost:${port}${path}` },
          (answer) => {
            answer.resume();
            answer.on("end", () => done(answer.statusCode ?? 0));
          },
        );
        request.on("error", fail);
        request.end(method === "GET" ? undefined : "{}");
      });
    try {
      expect(await through("/about")).toBe(200);
      expect(await connectTo(proxy.server, `site.localhost:${port}`)).toMatch(/ 200 /);
      // A redirect keeps its method, so the proxy checks what a page's own request would be checked for.
      expect(await through("/__goodfellow/api/write", "POST")).toBe(403);
      expect(await through("/__goodfellow/api/files?dir=content")).toBe(403);
      expect(asked).toEqual(["GET /about"]);
    } finally {
      await proxy.close();
      await new Promise((done) => site.close(done));
    }
  });
});
