/**
 * Automated accessibility checks of built pages, for `goodfellow build` and
 * `goodfellow-next finish`: the site checks that need rendered pages
 * (`renderedProblems()`), and axe-core's rules, run in happy-dom. Automated
 * checks find only some problems, so they never show that a site is fully
 * accessible.
 *
 * Node only, and an entry of its own, so nothing else loads axe-core. Pages are
 * checked on worker threads (`node-accessibility-worker.ts`) where there are
 * enough of them to be worth starting threads for.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parentPort, Worker } from "node:worker_threads";
import { Window } from "happy-dom";
import {
  absoluteUrl,
  FOOTER_FILE,
  formatSiteProblem,
  GOODFELLOW_VERSION,
  HEADER_FILE,
  oneLine,
  problemKey,
  type RemoteFetch,
  readRemoteText,
  renderedProblems,
  type SiteProblem,
} from "./index.js";

/** A built page: its address, the content file its own content comes from, and its HTML. */
export interface BuiltPage {
  path: string;
  file: string;
  html: string;
  /** For members only: checked every build and left out of the record, which is published for anyone to read. */
  membersOnly?: boolean;
}

/**
 * axe-core's rules that these checks leave out: ones the site checks make in
 * words editors understand (alt text, heading levels, and links' text, and the
 * theme's contrast), and ones that need a browser's layout, which happy-dom
 * doesn't have.
 */
const LEFT_OUT = ["color-contrast", "color-contrast-enhanced", "heading-order", "image-alt", "link-name"];

/** What axe-core's rules mean, in plain words, for the ones sites are likeliest to break. Others use axe's own. */
const PLAIN_WORDS: Record<string, string> = {
  "aria-allowed-attr": "An element has an ARIA attribute it can't have, which can confuse screen readers.",
  "aria-hidden-focus": "Something hidden from screen readers can still be reached with the keyboard.",
  "aria-required-attr": "An element with an ARIA role is missing an attribute that role needs.",
  "aria-valid-attr-value": "An ARIA attribute has a value it can't have.",
  "button-name": "A button has no text, so people who can't see it don't know what it does.",
  "document-title": "The page has no title for browser tabs and screen readers.",
  "duplicate-id-aria":
    "Two elements share an id that labels or describes something, so screen readers may read the wrong one.",
  "empty-heading": "A heading has no text.",
  "empty-table-header": "A table has a column or row heading with no text.",
  "frame-title": "An embedded frame, such as a video or map, has no title saying what it is.",
  "html-has-lang": "The page doesn't say what language it's in, so screen readers may read it with the wrong voice.",
  "html-lang-valid": "The page's language isn't one browsers know.",
  label: "A form field has no label saying what to enter.",
  "landmark-complementary-is-top-level":
    "Something marked as an aside is inside another part of the page, where asides don't belong.",
  "landmark-no-duplicate-banner":
    "The page has more than one header, so screen readers can't tell which is the page's.",
  "landmark-no-duplicate-contentinfo":
    "The page has more than one footer, so screen readers can't tell which is the page's.",
  "landmark-unique": "Two parts of the page have the same name, so screen readers can't tell them apart.",
  list: "A list has something other than list items in it.",
  listitem: "A list item isn't in a list.",
  "meta-viewport": "The page stops people zooming in.",
  "nested-interactive": "A link or button has another one inside it, which keyboards and screen readers can't use.",
  region: "Some of the page's content isn't in its header, main content, or footer, so screen readers may skip it.",
  "role-img-alt": "Something shown as an image has no description.",
  "scrollable-region-focusable": "A part of the page that scrolls can't be scrolled with the keyboard.",
  "select-name": "A drop-down list has no label saying what to choose.",
  "svg-img-alt": "A drawing (SVG) shown as an image has no description.",
  "td-headers-attr": "A table cell refers to headings the table doesn't have.",
  "th-has-data-cells": "A table heading has no cells under it.",
  "video-caption": "A video has no captions.",
};

let axeSource: string | undefined;

async function loadAxe(): Promise<string> {
  axeSource ??= await readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
  return axeSource;
}

interface AxeResults {
  violations: Array<{ id: string; help: string; nodes: Array<{ target: unknown[] }> }>;
}

/** The file the part of a page an element is in comes from: the header, the footer, or the page's own content. */
function fileFor(document: Window["document"], target: unknown[], page: BuiltPage): string {
  const selector = target.length === 1 && typeof target[0] === "string" ? target[0] : undefined;
  const element = selector ? document.querySelector(selector) : null;
  if (element?.closest(".gf-header")) return HEADER_FILE;
  if (element?.closest(".gf-footer")) return FOOTER_FILE;
  return page.file;
}

/** Tailwind's breakpoints' widths, for classes such as `lg:hidden` and `max-sm:hidden`. */
const SCREENS: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, "2xl": 1536 };
const SCREEN_ORDER = Object.keys(SCREENS);

/** Display classes, which decide whether a responsive `hidden` hides an element. */
const DISPLAY =
  /^(hidden|block|inline|inline-block|flex|inline-flex|grid|inline-grid|contents|flow-root|table|list-item)$/;

/** A class's screen variants and base, or `undefined` for one with any other variant, such as `dark:` or `hover:`. */
function screenClass(name: string): { tier: number; applies: (width: number) => boolean; base: string } | undefined {
  const variants = name.split(":");
  const base = variants.pop() ?? "";
  const tests: Array<(width: number) => boolean> = [];
  let tier = 0;
  for (const variant of variants) {
    const below = variant.startsWith("max-") ? variant.slice(4) : undefined;
    const screen = SCREENS[below ?? variant];
    if (screen === undefined) return undefined;
    tests.push(below ? (width) => width < screen : (width) => width >= screen);
    tier = Math.max(tier, SCREEN_ORDER.indexOf(below ?? variant) + 1);
  }
  return { tier, base, applies: (width) => tests.every((test) => test(width)) };
}

/**
 * Whether classes such as `max-sm:hidden` or `hidden lg:block` hide an
 * element on a screen this wide: the display class with the widest
 * breakpoint that applies wins, as Tailwind orders them. An element whose
 * hiding doesn't depend on the screen (plain `hidden`, or `dark:block`) isn't
 * one, and is checked as before.
 */
function hiddenAt(className: string, width: number): boolean {
  const display = className
    .split(/\s+/)
    .map(screenClass)
    .filter((found) => found !== undefined && DISPLAY.test(found.base));
  if (!display.some((found) => found && found.tier > 0)) return false;
  let shown: { tier: number; base: string } | undefined;
  for (const found of display) {
    if (found?.applies(width) && (!shown || found.tier >= shown.tier)) shown = found;
  }
  return shown?.base === "hidden";
}

/**
 * The widths to check a page at: one on each side of every breakpoint its
 * responsive display classes use, or none where it has none, so a block hidden
 * on phones and shown on computers in its place, as editors' Style settings
 * do, is checked as each screen shows the page, never as two of it at once.
 */
function screenWidths(document: Window["document"]): number[] {
  const used = new Set<number>();
  for (const element of document.querySelectorAll("[class]")) {
    for (const name of (element.getAttribute("class") ?? "").split(/\s+/)) {
      const found = name.includes(":") ? screenClass(name) : undefined;
      if (!found || !DISPLAY.test(found.base)) continue;
      for (const variant of name.split(":").slice(0, -1)) {
        const screen = SCREENS[variant.replace(/^max-/, "")];
        if (screen !== undefined) used.add(screen);
      }
    }
  }
  if (used.size === 0) return [];
  const sorted = [...used].sort((a, b) => a - b);
  return [(sorted[0] ?? 0) - 1, ...sorted];
}

type AxeProblem = SiteProblem & { kind: "accessibility" };
type Axe = { run: (context: unknown, options: unknown) => Promise<AxeResults> };

/** axe-core's findings in a page's document as it is now, by rule and file, by `rules` where given. */
async function axeRun(axe: Axe, page: BuiltPage, document: Window["document"], rules?: string[]) {
  const options = {
    resultTypes: ["violations"],
    ...(rules
      ? { runOnly: { type: "rule", values: rules } }
      : { rules: Object.fromEntries(LEFT_OUT.map((rule) => [rule, { enabled: false }])) }),
  };
  // Made in the page's own realm, so nothing in it holds an object, or a constructor, of the build's.
  const inPage = (document.defaultView as unknown as { JSON: JSON }).JSON.parse(JSON.stringify(options));
  const results = await axe.run(document, inPage);
  const found = new Map<string, AxeProblem>();
  for (const violation of results.violations) {
    for (const node of violation.nodes) {
      const file = fileFor(document, node.target, page);
      const key = `${violation.id} ${file}`;
      const existing = found.get(key);
      if (existing) existing.count += 1;
      else {
        found.set(key, {
          kind: "accessibility",
          severity: "warning",
          file,
          path: page.path,
          rule: violation.id,
          help: PLAIN_WORDS[violation.id] ?? `${violation.help}.`,
          count: 1,
        });
      }
    }
  }
  return found;
}

/**
 * axe-core's findings on one built page, by rule and file. Where it finds any
 * on a page that looks different on different screens, they're found again as
 * each width shows it, without what that width hides, and only those are
 * kept: hiding blocks can't bring a problem the whole page doesn't have, but
 * two blocks never shown at once, such as a menu for phones and one for
 * computers, can look like one.
 */
async function axeProblems(page: BuiltPage): Promise<SiteProblem[]> {
  // The page's own scripts never run, inline ones and event handlers included, since they're the site's content,
  // which mustn't reach the build: only axe-core runs, through `eval()`, which happy-dom allows regardless.
  const window = new Window({
    url: "https://localhost/",
    settings: {
      enableJavaScriptEvaluation: false,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      navigation: {
        disableMainFrameNavigation: true,
        disableChildFrameNavigation: true,
        disableChildPageNavigation: true,
      },
    },
  });
  try {
    const { document } = window;
    document.write(page.html);
    window.eval(await loadAxe());
    const axe = (window as unknown as { axe: Axe }).axe;
    const whole = await axeRun(axe, page, document);
    const widths = whole.size > 0 ? screenWidths(document) : [];
    if (widths.length === 0) return [...whole.values()];
    // Only the rules the whole page broke, since hiding blocks can't break others.
    const rules = [...new Set([...whole.values()].map((problem) => problem.rule))];
    const found = new Map<string, AxeProblem>();
    for (const width of widths) {
      const hidden = [...document.querySelectorAll("[class]")].filter((element) =>
        hiddenAt(element.getAttribute("class") ?? "", width),
      );
      // Taken out, outermost first, and put back where they were afterwards.
      const taken = hidden
        .filter((element) => !hidden.some((other) => other !== element && other.contains(element)))
        .map((element) => ({ element, parent: element.parentNode, next: element.nextSibling }));
      for (const { element } of taken) element.remove();
      try {
        for (const [key, problem] of await axeRun(axe, page, document, rules)) {
          const before = found.get(key);
          if (!before || before.count < problem.count) found.set(key, problem);
        }
      } finally {
        for (const { element, parent, next } of taken.reverse()) parent?.insertBefore(element, next);
      }
    }
    return [...found.values()];
  } finally {
    await window.happyDOM.close();
  }
}

/**
 * What automated checks find on built pages: the site checks that need
 * rendered pages, and axe-core's. The header's and footer's problems, on every
 * page, are listed once.
 */
export async function checkBuiltPages(pages: readonly BuiltPage[]): Promise<SiteProblem[]> {
  return (await checkBuiltPagesKept(pages)).problems;
}

/**
 * Where builds publish what axe-core found on each page, beside the pages, so
 * the next build checks only pages whose HTML has changed (`checksRecordFor()`).
 */
export const CHECKS_RECORD_PATH = "goodfellow-checks.json";

/** Set to `1` to check every page, without reading the last build's record, as this repository's CI does. */
export const CHECK_ALL_VARIABLE = "GOODFELLOW_CHECK_ALL";

/** One of axe-core's findings on a page, kept without the page's address or files, which the HTML's hash stands for. */
interface KeptProblem {
  rule: string;
  help: string;
  count: number;
  /** Where on the page: its own content, or the header or footer. */
  in: "page" | "header" | "footer";
}

/**
 * What axe-core found on each page a build checked, by the hash of the page's
 * HTML as checked (`checkedHash()`), and what checked them (`checker()`), so
 * findings are kept only where the same checks would find the same.
 */
export interface ChecksRecord {
  version: 1;
  checker: string;
  pages: Record<string, KeptProblem[]>;
}

let checkerId: Promise<string> | undefined;

/**
 * What checks pages, as a hash of Goodfellow's release, axe-core's code, and
 * this module's own, so a change to any of them, even between releases, checks
 * every page again.
 */
function checker(): Promise<string> {
  checkerId ??= (async () => {
    const own = await readFile(fileURLToPath(import.meta.url), "utf8").catch(() => "");
    const hash = createHash("sha256")
      .update(GOODFELLOW_VERSION)
      .update("\0")
      .update(await loadAxe());
    return hash.update("\0").update(own).digest("hex");
  })();
  return checkerId;
}

/** Elements whose text browsers read as text, not tags, to their own end tag. */
const RAW_TEXT = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);

const isLetter = (char: string) => (char >= "a" && char <= "z") || (char >= "A" && char <= "Z");
const isSpace = (char: string) => char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\f";

/** Where a comment starting at `open` (`<!--`) ends, as browsers end it. */
function commentEnd(text: string, open: number): number {
  if (text.startsWith("<!-->", open)) return open + 5;
  if (text.startsWith("<!--->", open)) return open + 6;
  const ends = [text.indexOf("-->", open + 4), text.indexOf("--!>", open + 4)].filter((at) => at !== -1);
  if (ends.length === 0) return text.length;
  const at = Math.min(...ends);
  return at + (text.startsWith("-->", at) ? 3 : 4);
}

/**
 * Where the tag starting at `open` ends, reading its attributes as browsers do,
 * so a `>` in a quoted value doesn't end it, and its name in lower case.
 */
function readTag(lower: string, open: number): { name: string; end: number } {
  let at = open + (lower.charAt(open + 1) === "/" ? 2 : 1);
  let name = "";
  while (at < lower.length && !isSpace(lower.charAt(at)) && lower.charAt(at) !== "/" && lower.charAt(at) !== ">") {
    name += lower.charAt(at);
    at += 1;
  }
  while (at < lower.length) {
    const char = lower.charAt(at);
    if (char === ">") return { name, end: at + 1 };
    if (isSpace(char) || char === "/") {
      at += 1;
      continue;
    }
    // An attribute's name, then its value where there's an "=".
    at += 1;
    while (at < lower.length && !isSpace(lower.charAt(at)) && !"/>=".includes(lower.charAt(at))) at += 1;
    while (isSpace(lower.charAt(at))) at += 1;
    if (lower.charAt(at) !== "=") continue;
    at += 1;
    while (isSpace(lower.charAt(at))) at += 1;
    const quote = lower.charAt(at);
    if (quote === '"' || quote === "'") {
      const close = lower.indexOf(quote, at + 1);
      at = close === -1 ? lower.length : close + 1;
    } else {
      while (at < lower.length && !isSpace(lower.charAt(at)) && lower.charAt(at) !== ">") at += 1;
    }
  }
  return { name, end: lower.length };
}

/** Where the text of a raw text element `name` ends: at its end tag, or the page's end. */
function rawTextEnd(lower: string, from: number, name: string): number {
  for (let at = lower.indexOf(`</${name}`, from); at !== -1; at = lower.indexOf(`</${name}`, at + 1)) {
    const next = lower.charAt(at + name.length + 2);
    if (next === ">" || next === "/" || isSpace(next)) return at;
  }
  return lower.length;
}

/**
 * The hash of a page's HTML as axe-core reads it here: without its scripts,
 * which never run and differ from build to build (Next.js's payload), or its
 * `<link>`s, whose files' names carry their contents' hashes and which
 * happy-dom loads nothing for. Everything else axe-core checks is kept.
 *
 * It reads the HTML as browsers do (comments, quoted attributes, and elements
 * whose text is text, such as `<textarea>`), searching on rather than with
 * patterns, so `<script` written in any of those isn't taken for a script. It
 * may take out less than browsers would, as in a script that `<!--` keeps
 * open past its first end tag, which only checks a page again, but never
 * more, which would keep the last build's findings for a page that changed.
 */
export function checkedHash(html: string): string {
  // Only ASCII's letters, so every offset in `lower` is the same in `html`: Unicode's lower case can be longer.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const hash = createHash("sha256");
  let from = 0;
  let at = 0;
  for (;;) {
    const open = lower.indexOf("<", at);
    if (open === -1) break;
    if (lower.startsWith("<!--", open)) {
      at = commentEnd(lower, open);
      continue;
    }
    if (lower.startsWith("<![cdata[", open)) {
      const close = lower.indexOf("]]>", open);
      at = close === -1 ? lower.length : close + 3;
      continue;
    }
    const first = lower.charAt(open + 1);
    const closing = first === "/" && isLetter(lower.charAt(open + 2));
    if (!isLetter(first) && !closing) {
      // A doctype, `<?…>`, or another bogus comment ends at the first ">"; a "<" alone is text.
      const bogus = first === "!" || first === "?" || first === "/";
      const close = bogus ? lower.indexOf(">", open) : -1;
      at = bogus ? (close === -1 ? lower.length : close + 1) : open + 1;
      continue;
    }
    const tag = readTag(lower, open);
    if (closing || !RAW_TEXT.has(tag.name)) {
      if (!closing && tag.name === "link") {
        hash.update(html.slice(from, open));
        from = tag.end;
      }
      at = tag.end;
      continue;
    }
    const textEnd = rawTextEnd(lower, tag.end, tag.name);
    const end = textEnd === lower.length ? textEnd : readTag(lower, textEnd).end;
    if (tag.name === "script") {
      hash.update(html.slice(from, open));
      from = end;
    }
    at = end;
  }
  hash.update(html.slice(from));
  return hash.digest("hex");
}

const PLACES = new Set(["page", "header", "footer"]);

/** A record read from the live site, as builds wrote it, or `undefined` for anything else. */
export function parseChecksRecord(text: string): ChecksRecord | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object") return undefined;
  const record = value as Partial<ChecksRecord>;
  if (record.version !== 1 || typeof record.checker !== "string") return undefined;
  if (!record.pages || typeof record.pages !== "object" || Array.isArray(record.pages)) return undefined;
  const pages: Record<string, KeptProblem[]> = {};
  for (const [hash, problems] of Object.entries(record.pages)) {
    if (!/^[0-9a-f]{64}$/.test(hash) || !Array.isArray(problems)) return undefined;
    const kept: KeptProblem[] = [];
    for (const problem of problems as unknown[]) {
      const { rule, help, count, in: place } = (problem ?? {}) as Partial<KeptProblem>;
      const valid =
        typeof rule === "string" &&
        typeof help === "string" &&
        Number.isInteger(count) &&
        (count ?? 0) > 0 &&
        typeof place === "string" &&
        PLACES.has(place);
      if (!valid) return undefined;
      kept.push({ rule, help, count: count as number, in: place });
    }
    pages[hash] = kept;
  }
  return { version: 1, checker: record.checker, pages };
}

/** The most of a record read, about 60,000 pages' worth. */
const MAX_RECORD_BYTES = 8_000_000;

/**
 * The record the live site's last build published (`CHECKS_RECORD_PATH`), at
 * the Site address, or `undefined` where there's none, it can't be read, or
 * `GOODFELLOW_CHECK_ALL` is set: then every page is checked.
 */
export async function readChecksRecord(
  siteUrl: string | undefined,
  options: { env?: NodeJS.ProcessEnv; fetch?: RemoteFetch } = {},
): Promise<ChecksRecord | undefined> {
  const env = options.env ?? process.env;
  if (!siteUrl || env[CHECK_ALL_VARIABLE] === "1") return undefined;
  try {
    const text = await readRemoteText(absoluteUrl(siteUrl, `/${CHECKS_RECORD_PATH}`), {
      what: "record of the last build's checks",
      accept: "application/json",
      limit: MAX_RECORD_BYTES,
      timeout: 5000,
      ...(options.fetch && { fetch: options.fetch }),
    });
    return parseChecksRecord(text);
  } catch {
    return undefined;
  }
}

/** Writes the record of what a build found beside its pages, for the next build. */
export async function writeChecksRecord(outDir: string, record: ChecksRecord): Promise<void> {
  await writeFile(join(outDir, CHECKS_RECORD_PATH), `${JSON.stringify(record)}\n`);
}

/** What checking built pages found, the record of it for the next build, and how many pages axe-core checked. */
export interface KeptChecks {
  problems: SiteProblem[];
  record: ChecksRecord;
  /** The pages this build's checks found what's on: those axe-core checked, and others with the same HTML. */
  checked: number;
  /** The pages that kept what `previous` found on the same HTML. */
  kept: number;
  /** The worker threads axe-core ran on, or 0 where it ran in this one. */
  threads: number;
}

/** How checks run: `threads` at most (0 keeps them in this thread), by default `checkThreads()` of the pages. */
export interface CheckOptions {
  threads?: number;
}

/** Pages a thread should have before another is worth starting, since each loads happy-dom and axe-core first. */
const PAGES_PER_THREAD = 4;
/** The most threads checks start, however many processors there are, since each holds a page's DOM at a time. */
const MAX_THREADS = 8;

/** How many threads to check `pages` pages on: one for every few pages, one per processor, or none for a few. */
export function checkThreads(pages: number, processors = availableParallelism()): number {
  const threads = Math.min(processors, Math.floor(pages / PAGES_PER_THREAD), MAX_THREADS);
  return threads >= 2 ? threads : 0;
}

/**
 * The worker threads' script, beside this module in core's build. Where it isn't, as in core's own tests (which run
 * the TypeScript sources) or where this module was bundled into something else, pages are checked in this thread.
 */
function workerScript(): URL | undefined {
  const url = new URL("./node-accessibility-worker.js", import.meta.url);
  return url.protocol === "file:" && existsSync(fileURLToPath(url)) ? url : undefined;
}

type CheckRequest = { id: number; page: BuiltPage };
type CheckAnswer = { id: number; problems: SiteProblem[] } | { id: number; error: string };

/** Answers a worker thread's parent: axe-core's findings on each page it sends. */
export function serveChecks(): void {
  const port = parentPort;
  if (!port) throw new Error("serveChecks() runs only in a worker thread.");
  port.on("message", async ({ id, page }: CheckRequest) => {
    try {
      port.postMessage({ id, problems: await axeProblems(page) } satisfies CheckAnswer);
    } catch (error) {
      port.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies CheckAnswer);
    }
  });
}

/**
 * axe-core's findings on each of `pages`, on up to `threads` worker threads, each taking the next page as it finishes
 * one, or in this thread where there's no worker script or fewer than two threads. A page that fails stops them all,
 * as it would in this thread.
 */
async function axeProblemsOf(
  pages: readonly BuiltPage[],
  threads: number,
): Promise<{ found: Map<BuiltPage, SiteProblem[]>; threads: number }> {
  const found = new Map<BuiltPage, SiteProblem[]>();
  const script = threads >= 2 ? workerScript() : undefined;
  if (!script) {
    for (const page of pages) found.set(page, await axeProblems(page));
    return { found, threads: 0 };
  }
  const count = Math.min(threads, pages.length);
  // Started inside `try`, so a thread that can't start still stops the ones before it.
  const workers: Worker[] = [];
  try {
    for (let i = 0; i < count; i++) workers.push(new Worker(script));
    let next = 0;
    await Promise.all(
      workers.map(
        (worker) =>
          new Promise<void>((resolve, reject) => {
            const send = () => {
              const id = next++;
              const page = pages[id];
              if (!page) return resolve();
              worker.postMessage({ id, page } satisfies CheckRequest);
            };
            worker.on("message", (answer: CheckAnswer) => {
              const page = pages[answer.id];
              if ("error" in answer) return reject(new Error(`Checking ${page?.path}: ${answer.error}`));
              if (page) found.set(page, answer.problems);
              // A page that can't be sent throws here, in the listener, where the promise wouldn't see it.
              try {
                send();
              } catch (error) {
                reject(error);
              }
            });
            worker.on("error", reject);
            // An answer that can't be read comes as this in place of `message`, after which the thread waits for good.
            worker.on("messageerror", reject);
            // Any end before its last page is answered is a failure, even a clean one, or the checks would wait for
            // good; after that, rejecting does nothing.
            worker.on("exit", (code) => reject(new Error(`A thread checking pages stopped with code ${code}.`)));
            send();
          }),
      ),
    );
  } finally {
    // Settled, so a thread that can't be stopped never hides the error that stopped the checks.
    await Promise.allSettled(workers.map((worker) => worker.terminate()));
  }
  return { found, threads: count };
}

const placeOf = (file: string): KeptProblem["in"] =>
  file === HEADER_FILE ? "header" : file === FOOTER_FILE ? "footer" : "page";

/**
 * `checkBuiltPages()`, keeping what `previous` (the live site's record) found
 * on pages whose HTML is the same as it was, where the same checks made it, so
 * a publish that changes one page checks one page. The site checks that need
 * rendered pages are quick, so they're always made again. Pages for members
 * only are left out of the record, since it's published at the Site address
 * for anyone, and a hash of a page tells whether a guess of it is right.
 */
export async function checkBuiltPagesKept(
  pages: readonly BuiltPage[],
  previous?: ChecksRecord,
  options: CheckOptions = {},
): Promise<KeptChecks> {
  const id = await checker();
  const reusable = previous?.checker === id ? previous.pages : {};
  // Where each page's findings come from, decided here alone, so the pages axe-core checks can be checked at once,
  // before the loop below, which follows it: an earlier page with the same HTML in this build (`same`), the last
  // build's record, or a check now. A members' page never takes the last build's findings, even through a public
  // page with the same HTML.
  const sources: Array<"same" | "record" | "check"> = [];
  const toCheck: BuiltPage[] = [];
  const keptBefore = new Map<string, boolean>();
  for (const page of pages) {
    const hash = checkedHash(page.html);
    const seenKept = keptBefore.get(hash);
    const same = seenKept !== undefined && !(page.membersOnly && seenKept);
    const fromRecord = !same && !page.membersOnly && Object.hasOwn(reusable, hash);
    sources.push(same ? "same" : fromRecord ? "record" : "check");
    if (!same && !fromRecord) toCheck.push(page);
    keptBefore.set(hash, same ? (seenKept ?? false) : fromRecord);
  }
  const fresh = await axeProblemsOf(toCheck, options.threads ?? checkThreads(toCheck.length));
  const record: ChecksRecord = { version: 1, checker: id, pages: {} };
  const found = new Map<string, SiteProblem>();
  // What each page's HTML has had found on it in this build, members' pages' too, and whether it was kept from the
  // last build rather than checked in this one.
  const seen = new Map<string, { problems: KeptProblem[]; kept: boolean }>();
  let checked = 0;
  let kept = 0;
  for (const [index, page] of pages.entries()) {
    const hash = checkedHash(page.html);
    const source = sources[index];
    let axe: SiteProblem[];
    const same = source === "same" ? seen.get(hash) : undefined;
    const fromRecord = source === "record" ? reusable[hash] : undefined;
    const before = same?.problems ?? fromRecord;
    const wasKept = same ? same.kept : fromRecord !== undefined;
    // A page the first pass didn't send to axe-core always has findings to take, or the record would say it has none.
    if (source !== "check" && !before) throw new Error(`No accessibility findings to keep for ${page.path}.`);
    if (before) {
      if (wasKept) kept += 1;
      else checked += 1;
      axe = before.map((problem) => ({
        kind: "accessibility",
        severity: "warning",
        file: problem.in === "header" ? HEADER_FILE : problem.in === "footer" ? FOOTER_FILE : page.file,
        path: page.path,
        rule: problem.rule,
        help: problem.help,
        count: problem.count,
      }));
    } else {
      checked += 1;
      const result = fresh.found.get(page);
      // Every page sent to axe-core has an answer, with no problems where it found none.
      if (!result) throw new Error(`axe-core gave no answer for ${page.path}.`);
      axe = result;
    }
    const problems = axe.flatMap((problem) =>
      problem.kind === "accessibility"
        ? [{ rule: problem.rule, help: problem.help, count: problem.count, in: placeOf(problem.file) }]
        : [],
    );
    seen.set(hash, { problems, kept: before !== undefined && wasKept });
    if (!page.membersOnly) record.pages[hash] = problems;
    for (const problem of [...renderedProblems(page), ...axe]) {
      const key = problemKey(problem);
      if (!found.has(key)) found.set(key, problem);
    }
  }
  return { problems: [...found.values()], record, checked, kept, threads: fresh.threads };
}

/** How many pages a build checked, where it kept what the last build found on the others, for its log. */
export function formatKeptChecks(checks: { checked: number; kept: number }): string[] {
  if (checks.kept === 0) return [];
  const pages = (count: number) => `${count} page${count === 1 ? "" : "s"}`;
  return [
    `Checked the accessibility of ${pages(checks.checked)}, keeping what the last build found on ${pages(checks.kept)} that haven't changed`,
  ];
}

/** GitHub Actions' workflow command escaping, for a message or a property. */
function escapeCommand(text: string, property = false): string {
  const escaped = text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  return property ? escaped.replaceAll(":", "%3A").replaceAll(",", "%2C") : escaped;
}

/** The checks of built pages, which can't show that a site is accessible, only some of what keeps it from being. */
const BUILT_PAGE_CHECKS = new Set<SiteProblem["kind"]>([
  "no-alt",
  "skipped-heading",
  "vague-link",
  "empty-link",
  "accessibility",
]);

/**
 * What the site checks found, for a build's log, such as `goodfellow build`'s and `goodfellow-next finish`'s: a count, then each
 * problem, and on GitHub Actions an annotation on its file too.
 */
export function reportSiteProblems(problems: SiteProblem[], env: NodeJS.ProcessEnv = process.env): string[] {
  if (problems.length === 0) return [];
  const count = (severity: SiteProblem["severity"], name: string) => {
    const found = problems.filter((problem) => problem.severity === severity).length;
    return found > 0 ? [`${found} ${name}${found === 1 ? "" : "s"}`] : [];
  };
  const lines = [`Site checks found ${[...count("error", "error"), ...count("warning", "warning")].join(" and ")}:`];
  // Each on one line, since what a problem names, such as a link's address or a heading's text, is an editor's.
  for (const problem of problems) lines.push(`  ${problem.severity}: ${oneLine(formatSiteProblem(problem))}`);
  if (problems.some((problem) => BUILT_PAGE_CHECKS.has(problem.kind))) {
    lines.push(
      "  Automated checks find only some accessibility problems. Try the site with a keyboard and a screen reader too.",
    );
  }
  if (env.GITHUB_ACTIONS === "true") {
    for (const problem of problems) {
      const title = problem.severity === "error" ? "A link goes nowhere" : "Could be better";
      lines.push(
        `::${problem.severity} file=${escapeCommand(problem.file, true)},title=${escapeCommand(title, true)}::${escapeCommand(formatSiteProblem(problem))}`,
      );
    }
  }
  return lines;
}
