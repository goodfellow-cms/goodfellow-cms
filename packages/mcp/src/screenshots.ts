/**
 * Screenshots on the editor's computer, with the Chrome or Microsoft Edge
 * it already has, through Playwright. Nothing is downloaded: without either
 * browser, the screenshot tool says so.
 *
 * Each picture gets a browser of its own, without the GPU, which headless
 * browsers on some computers can't keep running (Chrome closes when its GPU
 * process fails), and a page is ready once it has loaded with its fonts and
 * images and its requests have stopped for a moment, rather than when the
 * network is idle for good, which a page may never be. A browser that closes
 * part-way is tried once more, with the other browser where there is one, and
 * what it said is passed on.
 */
import { isPrivateHost } from "@goodfellow-cms/core";
import { DEV_API_PREFIX } from "@goodfellow-cms/core/node";
import { ToolError } from "./content.js";
import { imagePage } from "./image-page.js";
import { pictureProxy } from "./picture-proxy.js";
import type { Screenshotter } from "./site.js";

interface PreviewWindow {
  goodfellowPreview?: (request: unknown) => Promise<{ ok: boolean; problem?: string }>;
}

/** How long one picture may take in all: Claude's apps give up on a tool after a minute. */
export const SCREENSHOT_TIME = 45_000;

/** How tall a picture may be: taller pages are cut off there, since Claude shrinks taller images anyway. */
export const MAX_SCREENSHOT_HEIGHT = 8_000;

/** How long requests must have stopped for before a page counts as ready. */
const QUIET = 500;

/** How long to wait for that quiet before taking the picture anyway. */
const MAX_SETTLE = 8_000;

/** Lines of what the browser said to pass on, for when it closes. */
const LOG_LINES = 4;

/** What the browser itself said, which Playwright puts in its errors after "Browser logs:", without its own lines. */
export function browserSaid(message: string): string {
  const logs = message.split(/Browser logs:/)[1]?.split(/Call log:/)[0] ?? "";
  return logs
    .replace(new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*m`, "g"), "")
    .split("\n")
    .map((line) => line.replace(/^\s*\[pid=\d+\]\[(?:err|out)\]\s*/, "").trim())
    .filter((line) => line && !/^<launch(?:ing|ed)>|^\[pid=\d+\]/.test(line))
    .slice(-LOG_LINES)
    .join(" / ");
}

type Chromium = typeof import("playwright-core").chromium;
type Browser = Awaited<ReturnType<Chromium["launch"]>>;
type Page = Awaited<ReturnType<Browser["newPage"]>>;

/**
 * What a development server's API gives pages being pictured: the admin panel's frames and description, the
 * registry, and feeds and calendar files, which the built site has too. Never the site's files, which a page's
 * script could send anywhere.
 */
const DEV_API_READS = /^(?:editor|plugins|registry)(?:\/|$)|^admin-site\/?$|^(?:[a-z0-9-]+\/)?(?:feeds|calendars)\//;

/**
 * Whether the browser may ask for `target` while picturing a page at `site`: the site's own address, and
 * otherwise only `https://` addresses outside this computer and private networks, since what a page loads ends up
 * in the picture Claude is given. A development server's API only for reading what pages need.
 */
export function pictureMayLoad(target: URL, site: URL, method = "GET"): boolean {
  if (["data:", "blob:", "about:"].includes(target.protocol)) return true;
  if (target.origin === site.origin) {
    // As a development server may read the path: Next.js matches its rewrites without case, after percent-decoding.
    const path = readPath(target.pathname);
    if (!path.includes(`${DEV_API_PREFIX}/`)) return true;
    const endpoint = path.slice(path.indexOf(`${DEV_API_PREFIX}/`) + DEV_API_PREFIX.length + 1);
    return (method === "GET" || method === "HEAD") && DEV_API_READS.test(endpoint);
  }
  return target.protocol === "https:" && !isPrivateHost(target.hostname);
}
/**
 * A path in lowercase, with its percent-encodings spelled out, runs of slashes as one, and `.` and `..` resolved as a
 * server would, however often encoded.
 */
function readPath(pathname: string): string {
  let path = pathname;
  for (let round = 0; round < 3; round++) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      decoded = path.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    }
    if (decoded === path) break;
    path = decoded;
  }
  const parts: string[] = [];
  for (const part of path
    .toLowerCase()
    .replace(/[/\\]+/g, "/")
    .split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return `/${parts.filter((part, index) => part !== "" || index === parts.length - 1).join("/")}`;
}

type Request = Parameters<Screenshotter["take"]>[0];

function refusedError(host: string): never {
  throw new ToolError(
    `There's no picture: the page was sent to ${host}, on this computer or a private network, which pictures never show.`,
  );
}

/** A browser that closed, or a page that crashed, while a picture was being taken. */
class BrowserClosed extends Error {
  override name = "BrowserClosed";
}

/** Waits until the page's requests have stopped for `QUIET`, its fonts are loaded, and its images are in, or until `MAX_SETTLE`. */
async function settle(page: Page, inFlight: () => number, until: number): Promise<void> {
  const settleUntil = Math.min(until, Date.now() + MAX_SETTLE);
  let quietSince = inFlight() === 0 ? Date.now() : 0;
  while (Date.now() < settleUntil) {
    if (inFlight() > 0) quietSince = 0;
    else if (!quietSince) quietSince = Date.now();
    else if (Date.now() - quietSince >= QUIET) break;
    await page.waitForTimeout(100);
  }
  await page
    .evaluate(async () => {
      await document.fonts?.ready;
      await Promise.all(
        [...document.images]
          .filter((image) => !image.complete)
          .map((image) => new Promise((done) => image.addEventListener("loadend", done, { once: true }))),
      );
    })
    .catch(() => {});
}

async function picture(browser: Browser, request: Request, until: number): Promise<Uint8Array> {
  const site = new URL(request.url);
  // Every request goes through it, redirects and every host's own addresses included, which the routes below can't
  // see. Playwright sends this computer's addresses through it too (`<-loopback>`).
  const proxy = await pictureProxy(site, { mayLoad: (target, method) => pictureMayLoad(target, site, method), until });
  try {
    return await pictureThrough(browser, request, until, proxy.server);
  } finally {
    await proxy.close();
  }
}

async function pictureThrough(browser: Browser, request: Request, until: number, proxy: string): Promise<Uint8Array> {
  const { url, width, preview, image, dark } = request;
  const site = new URL(url);
  // The page runs the site's scripts, unasked by the person: they may load what the page needs, but nothing on
  // this computer or its network (such as a development server's API, which takes any page here at its word), and
  // nothing a service worker or another window would load out of sight of the checks below.
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    colorScheme: dark ? "dark" : "light",
    serviceWorkers: "block",
    proxy: { server: proxy },
  });
  const page = await context.newPage();
  context.on("page", (opened) => {
    if (opened !== page) void opened.close().catch(() => {});
  });
  await context.route("**/*", (route) => {
    const asked = route.request();
    const target = new URL(asked.url());
    // A draft's files are handed only to the site's own preview page.
    const leaves = preview && asked.isNavigationRequest() && asked.frame() === page.mainFrame();
    if (!pictureMayLoad(target, site, asked.method()) || (leaves && target.origin !== site.origin)) {
      return route.abort("blockedbyclient");
    }
    return route.continue();
  });
  // Browsers follow redirects without asking the routes above again: a page redirected where it may not load has
  // already been asked for, but is never pictured.
  let refused: string | undefined;
  page.on("request", (asked) => {
    if (asked.redirectedFrom() && !pictureMayLoad(new URL(asked.url()), site, asked.method())) {
      refused ??= new URL(asked.url()).host;
    }
  });
  let inFlight = 0;
  page.on("request", () => inFlight++);
  page.on("requestfinished", () => inFlight--);
  page.on("requestfailed", () => inFlight--);
  let crashed = false;
  page.on("crash", () => {
    crashed = true;
  });
  const left = () => Math.max(1_000, until - Date.now());
  try {
    if (image) await page.setContent(imagePage(url), { waitUntil: "load", timeout: left() });
    else await page.goto(url, { waitUntil: "load", timeout: left() });
    // A page the proxy refused is never shown, so there's nothing to wait for.
    if (refused) refusedError(refused);
    if (preview) {
      await page.waitForFunction(() => typeof (window as PreviewWindow).goodfellowPreview === "function", null, {
        timeout: left(),
      });
      if (new URL(page.url()).origin !== site.origin) {
        throw new ToolError("The draft couldn't be shown: the site's preview page sent the browser to another site.");
      }
      // Checked again where the files are handed over, since the page may have gone elsewhere since.
      const result = await page.evaluate(
        ({ handed, origin }) =>
          location.origin === origin
            ? (window as PreviewWindow).goodfellowPreview?.(handed)
            : { ok: false, problem: "the site's preview page sent the browser to another site." },
        { handed: preview, origin: site.origin },
      );
      if (!result?.ok) {
        throw new ToolError(
          `The draft couldn't be shown: ${result?.problem ?? "the site's preview page didn't answer"}`,
        );
      }
    }
    await settle(page, () => inFlight, until);
    if (refused) refusedError(refused);
    const height = await page.evaluate(() =>
      Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0),
    );
    return new Uint8Array(
      await page.screenshot({
        fullPage: true,
        clip: { x: 0, y: 0, width, height: Math.max(1, Math.min(height, MAX_SCREENSHOT_HEIGHT)) },
        type: "png",
        animations: "disabled",
        caret: "hide",
        timeout: left(),
      }),
    );
  } catch (error) {
    if (error instanceof ToolError) throw error;
    // The proxy refused where an https page was sent, which the browser reports only as a failed tunnel.
    if (refused) refusedError(refused);
    if (crashed || !browser.isConnected() || /closed|crash/i.test((error as Error).message)) {
      throw new BrowserClosed((error as Error).message);
    }
    if ((error as Error).name === "TimeoutError") {
      throw new ToolError(
        `${new URL(url).host} took too long to show the page, so there's no picture. It may be slow or not answering just now; try again in a moment.`,
      );
    }
    throw error;
  }
}

/**
 * The variables a browser needs to start and draw pages on Linux, macOS, and Windows: where programs, the home
 * folder, and temporary files are, the display, language, time zone, and fonts. Names are compared without case,
 * as Windows does.
 */
const BROWSER_VARIABLES = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TMP",
  "TEMP",
  "LANG",
  "LANGUAGE",
  "TZ",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "XAUTHORITY",
  "DBUS_SESSION_BUS_ADDRESS",
  "FONTCONFIG_FILE",
  "FONTCONFIG_PATH",
  "__CF_USER_TEXT_ENCODING",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMW6432",
  "PROGRAMDATA",
  "COMMONPROGRAMFILES",
  "COMMONPROGRAMFILES(X86)",
  "LOCALAPPDATA",
  "APPDATA",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "USERNAME",
  "COMPUTERNAME",
  "OS",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
]);

/**
 * The environment the browser starts with: only what it needs from this one (`BROWSER_VARIABLES`, and the
 * language's `LC_` and the desktop's `XDG_` variables), never the connector's sign-ins or anything else this
 * computer keeps in its environment, such as databases' addresses, since the pages it shows are the site's, which
 * anyone who can edit it writes.
 */
export function browserEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) => {
      const upper = name.toUpperCase();
      const needed = BROWSER_VARIABLES.has(upper) || /^(?:LC|XDG)_[A-Z_]+$/.test(upper);
      return value === undefined || !needed ? [] : [[name, value]];
    }),
  );
}

/**
 * Why a browser that didn't start couldn't make Chrome's sandbox, by what Chrome says rather than any message
 * that names one: `root` where it won't run as root, `sandbox` where the computer wouldn't let it.
 */
export function sandboxFailed(message: string): "root" | "sandbox" | undefined {
  if (/Running as root without --no-sandbox is not supported/i.test(message)) return "root";
  if (/No usable sandbox|SUID sandbox|setuid sandbox|Failed to move to new namespace/i.test(message)) return "sandbox";
  return undefined;
}

/**
 * Screenshots with this computer's Chrome or Edge, or `executablePath`, each
 * in Chrome's sandbox. `sandbox: false` is for containers that can't run
 * one, such as CI's, and never for a connector on someone's computer.
 */
export function localScreenshots(options: { executablePath?: string; sandbox?: boolean } = {}): Screenshotter {
  return {
    async take(request) {
      let chromium: Chromium;
      try {
        ({ chromium } = await import("playwright-core"));
      } catch {
        throw new ToolError("Screenshots aren't available: this copy of the connector was installed without them.");
      }
      const until = Date.now() + SCREENSHOT_TIME;
      const browsers: Array<{ name: string; launch: { executablePath?: string; channel?: string } }> =
        options.executablePath
          ? [{ name: "The browser", launch: { executablePath: options.executablePath } }]
          : [
              { name: "Chrome", launch: { channel: "chrome" } },
              { name: "Microsoft Edge", launch: { channel: "msedge" } },
            ];
      const found: typeof browsers = [];
      const closed: string[] = [];
      let noSandbox: "root" | "sandbox" | undefined;
      // Each browser once, and the first one found again when it's the only one: a closed browser is tried twice.
      for (let attempt = 0; attempt < 2 && Date.now() < until; attempt++) {
        const candidates = attempt === 0 ? browsers : found.length > 1 ? found.slice(1) : found;
        let browser: Browser | undefined;
        let name = "";
        for (const candidate of candidates) {
          browser = await chromium
            .launch({
              ...candidate.launch,
              headless: true,
              // Chrome's own sandbox, which Playwright turns off unless asked, so a page can't reach this computer.
              chromiumSandbox: options.sandbox !== false,
              env: browserEnvironment(process.env),
              args: ["--disable-gpu"],
              timeout: Math.max(1_000, until - Date.now()),
            })
            .catch((error: Error) => {
              noSandbox = sandboxFailed(error.message) ?? noSandbox;
              return undefined;
            });
          if (browser) {
            name = candidate.name;
            if (attempt === 0) found.push(...browsers.slice(browsers.indexOf(candidate)));
            break;
          }
        }
        if (!browser) break;
        try {
          return await picture(browser, request, until);
        } catch (error) {
          if (!(error instanceof BrowserClosed)) throw error;
          const said = browserSaid(error.message);
          closed.push(`${name} closed while showing the page${said ? `, saying: ${said}` : ""}.`);
        } finally {
          await browser.close().catch(() => {});
        }
      }
      if (closed.length > 0) {
        throw new ToolError(
          `There's no picture: ${closed.join(" ")} Something on this computer may be stopping the browser running without a window, such as security software, or it may need restarting to finish an update.`,
        );
      }
      if (noSandbox === "root") {
        throw new ToolError(
          "There's no picture: the browser won't start its sandbox, which keeps the pages it shows from reaching this computer, for a program running as the computer's administrator (root). Run the connector as an ordinary user instead.",
        );
      }
      if (noSandbox) {
        throw new ToolError(
          "There's no picture: the browser couldn't start its sandbox, which keeps the pages it shows from reaching this computer. Restarting the computer may help; otherwise, ask whoever looks after it whether something, such as security software or a container, stops programs making sandboxes.",
        );
      }
      throw new ToolError(
        "Screenshots need Google Chrome or Microsoft Edge on this computer, or GOODFELLOW_BROWSER set to another Chromium-based browser.",
      );
    },
  };
}
