import { readdirSync, readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { BROKER_ADDRESSES, builtSites, COMPANY, NEXT_SERVER } from "./scripts/site.mjs";

const PORT = 4400;

type Server = {
  command: string;
  url: string;
  reuseExistingServer: false;
  timeout: number;
  env?: Record<string, string>;
};

/**
 * Loaded into every Node process a test server runs, builds included, so Google Fonts' addresses are answered with
 * fake files (`fixtures/google-fonts.mjs`) and no test depends on reaching Google.
 */
const FAKE_GOOGLE_FONTS = `--import=${new URL("fixtures/google-fonts.mjs", import.meta.url).href}`;

function server(command: string, url: string, timeout: number, env?: Record<string, string>): Server {
  const nodeOptions = [process.env.NODE_OPTIONS, FAKE_GOOGLE_FONTS].filter(Boolean).join(" ");
  return { command, url, reuseExistingServer: false, timeout, env: { ...env, NODE_OPTIONS: nodeOptions } };
}

function builtSite(name: keyof typeof builtSites): Server {
  return server(
    `node scripts/start-built-site.mjs ${name}`,
    `http://localhost:${builtSites[name].port}/admin/`,
    120_000,
  );
}

/**
 * Every test server, each with what a spec says when it uses it: its address's port, or the constant naming it.
 * The `goodfellow dev` site is the tests' `baseURL`, so every run starts it.
 */
const SERVERS: { server: Server; usedBy?: RegExp }[] = [
  // The starter under `goodfellow dev`. The secret is the one the test plugin Keeper's task signs with
  // (`media-storage.spec.ts`), as a site's CI would have.
  {
    server: server(`node scripts/start-site.mjs ${PORT}`, `http://localhost:${PORT}/admin`, 60_000, {
      KEEPER_KEY: "secret",
    }),
  },
  // The Next.js template under `next dev`.
  { server: server("node scripts/start-next-site.mjs 4403", "http://localhost:4403/about/", 120_000), usedBy: /4403/ },
  // A production build of the Next.js template served from /site/, like a GitHub Pages project site.
  {
    server: server("node scripts/start-next-built-site.mjs 4404", "http://localhost:4404/site/", 240_000),
    usedBy: /4404|NEXT_BASE/,
  },
  // The Next.js template as a full-stack site, with a server and a sign-in of its own, on a fake GitHub.
  {
    server: server(
      `node scripts/start-next-server-site.mjs ${NEXT_SERVER.port}`,
      `http://localhost:${NEXT_SERVER.port}/sign-in/`,
      240_000,
    ),
    usedBy: /NEXT_SERVER/,
  },
  // The company example, built into a Cloudflare Worker with vinext and served in workerd with a local D1
  // database, with its content repository on a fake GitHub.
  {
    server: server(
      `node scripts/start-company-site.mjs ${COMPANY.port}`,
      `http://localhost:${COMPANY.port}/sign-in/`,
      300_000,
    ),
    usedBy: /\bCOMPANY\b/,
  },
  // The documentation site, built and served from a subfolder, with its search index.
  {
    server: server("node scripts/start-docs-site.mjs 4406", "http://localhost:4406/goodfellow-cms/", 120_000),
    usedBy: /4406/,
  },
  // The token broker, which shows the broker site's admin panel in its frame.
  {
    server: server("node scripts/start-broker.mjs", `${BROKER_ADDRESSES.broker}/`, 60_000),
    usedBy: /BROKER_ADDRESSES/,
  },
  // Production builds of the starter with each git backend, as a demo, with its content in a repository of its
  // own, with an admin address, and with a token broker, served like a static host.
  // Every registry block, built with `goodfellow build`, whose islands run with Preact.
  {
    server: server("node scripts/start-preact-site.mjs", "http://localhost:4415/registry/", 120_000),
    usedBy: /4415/,
  },
  { server: builtSite("github"), usedBy: /GITHUB_SITE|builtSites\.github|4401/ },
  { server: builtSite("gitlab"), usedBy: /GITLAB_SITE|builtSites\.gitlab|4402/ },
  { server: builtSite("bitbucket"), usedBy: /BITBUCKET_SITE|builtSites\.bitbucket|4414/ },
  { server: builtSite("demo"), usedBy: /builtSites\.demo|4405/ },
  { server: builtSite("content"), usedBy: /builtSites\.content|4410/ },
  { server: builtSite("admin"), usedBy: /ADMIN_ADDRESSES|builtSites\.admin|4411/ },
  { server: builtSite("broker"), usedBy: /BROKER_ADDRESSES|builtSites\.broker|4412/ },
];

/**
 * Whether a spec file is one a file filter names. Playwright reads filters as regular expressions, but
 * choosing servers reads them as text, which is how they're written (`next islands`), so text from the
 * command line is never made into a pattern.
 */
function namedBy(filter: string, file: string): boolean {
  return file.includes(filter);
}

/** The spec files a run is for, by name and separated by commas, which `scripts/test-groups.mjs` sets. */
export const SPECS_VARIABLE = "E2E_SPECS";

/**
 * Every option `playwright test --help` lists, by how Playwright's command line (commander) gives it a value, so the
 * server choice reads the arguments as Playwright does and never takes a value, such as `--trace off`'s, for a spec.
 * `scripts/test-groups.mjs` checks these against Playwright's own help before every run, so an upgrade that adds an
 * option fails loudly there; an option that isn't listed starts every server.
 */
export const TEST_OPTIONS = {
  /** `<value>`: the next argument, whatever it is. */
  value: [
    "--add-reporter",
    "--browser",
    "-c",
    "--config",
    "-g",
    "--grep",
    "-G",
    "--grep-invert",
    "--global-timeout",
    "-j",
    "--workers",
    "--last-failed-file",
    "--max-failures",
    "--output",
    "--repeat-each",
    "--reporter",
    "--retries",
    "--run-agents",
    "--shard",
    "--test-list",
    "--test-list-invert",
    "--timeout",
    "--trace",
    "--tsconfig",
    "--ui-host",
    "--ui-port",
    "--update-source-method",
  ],
  /** `<value...>`: every argument up to the next one starting with `-`. */
  values: ["--project"],
  /** `[value]`: the next argument, unless it starts with `-`, whether or not it's a value the option accepts. */
  optional: ["--debug", "--only-changed", "-u", "--update-snapshots"],
  /** No value. */
  flag: [
    "--fail-on-flaky-tests",
    "--forbid-only",
    "--fully-parallel",
    "--headed",
    "--ignore-snapshots",
    "--last-failed",
    "--list",
    "--no-deps",
    "--pass-with-no-tests",
    "--quiet",
    "--ui",
    "-x",
    "-h",
    "--help",
  ],
} as const;

const OPTION_KINDS = new Map<string, keyof typeof TEST_OPTIONS>(
  Object.entries(TEST_OPTIONS).flatMap(([kind, names]) =>
    names.map((name) => [name, kind as keyof typeof TEST_OPTIONS] as const),
  ),
);

/**
 * The test filters in a run's arguments, read as Playwright reads them, or `undefined` where they can't be told
 * apart from options' values, such as after an option this config doesn't know, so every server starts.
 */
export function testFilters(args: readonly string[]): string[] | undefined {
  const filters: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    // What follows `--` isn't a filter: Playwright leaves it out of them.
    if (arg === "--") break;
    if (!arg.startsWith("-")) {
      if (arg !== "test") filters.push(arg.replace(/(:\d+)+$/, ""));
      continue;
    }
    // `--trace=off` carries its value.
    const name = arg.startsWith("--") && arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
    const kind = OPTION_KINDS.get(name);
    if (!kind) return undefined;
    if (name !== arg || kind === "flag") continue;
    if (kind === "value") i++;
    else if (kind === "optional") {
      if (i + 1 < args.length && !(args[i + 1] ?? "").startsWith("-")) i++;
    } else {
      while (i + 1 < args.length && !(args[i + 1] ?? "").startsWith("-")) i++;
    }
  }
  return filters;
}

/**
 * The servers a run needs: every one when it names no spec files (the whole suite, or a `--grep` across it),
 * and otherwise the `goodfellow dev` site and the servers the named specs use, since starting them all at once
 * takes more memory than some computers have. `E2E_ALL_SERVERS=1` starts every one regardless.
 */
function serversFor(args: string[]): Server[] {
  const all = SERVERS.map(({ server }) => server);
  if (process.env.E2E_ALL_SERVERS) return all;
  const names = readdirSync(new URL("tests/", import.meta.url)).filter((name) => name.endsWith(".spec.ts"));
  // `scripts/test-groups.mjs` names its group's specs exactly, since the filters it gives Playwright are patterns.
  const listed = process.env[SPECS_VARIABLE]?.split(",").filter(Boolean);
  let chosen: string[];
  if (listed?.length) {
    chosen = names.filter((name) => listed.includes(name));
  } else {
    const filters = testFilters(args);
    if (!filters?.length) return all;
    // A filter that names no spec may be a pattern Playwright matches some other way, so start everything rather than guess.
    if (filters.some((filter) => !names.some((name) => namedBy(filter, `tests/${name}`)))) return all;
    chosen = names.filter((name) => filters.some((filter) => namedBy(filter, `tests/${name}`)));
  }
  const specs = chosen.map((name) => readFileSync(new URL(`tests/${name}`, import.meta.url), "utf8"));
  if (!specs.length) return all;
  return SERVERS.filter(({ usedBy }) => !usedBy || specs.some((text) => usedBy.test(text))).map(({ server }) => server);
}

/** The most servers, besides the `goodfellow dev` site, that a group of specs starts at once. */
const GROUP_SERVERS = 4;

/**
 * The spec files in groups that each start at most `GROUP_SERVERS` servers besides the `goodfellow dev` site,
 * for `scripts/test-groups.mjs` to run one after another: starting every server at once took more memory than
 * CI's runners have. Specs that use the most servers are placed first, each in the group whose servers it adds
 * fewest to, so specs that share a server mostly run where it's already started.
 */
export function specGroups(): string[][] {
  const specs = readdirSync(new URL("tests/", import.meta.url))
    .filter((name) => name.endsWith(".spec.ts"))
    .sort()
    .map((name) => {
      const text = readFileSync(new URL(`tests/${name}`, import.meta.url), "utf8");
      const used = SERVERS.flatMap(({ usedBy }, index) => (usedBy?.test(text) ? [index] : []));
      return { name, used };
    })
    .sort((a, b) => b.used.length - a.used.length);
  const groups: { servers: Set<number>; specs: string[] }[] = [];
  for (const spec of specs) {
    const fits = groups
      .map((group) => ({ group, added: spec.used.filter((index) => !group.servers.has(index)).length }))
      .filter(({ group, added }) => group.servers.size + added <= GROUP_SERVERS)
      // Fewest servers added, then the group with fewest servers, so specs needing only the dev site spread out.
      .sort((a, b) => a.added - b.added || a.group.servers.size - b.group.servers.size);
    let group = fits[0]?.group;
    if (!group) {
      group = { servers: new Set(), specs: [] };
      groups.push(group);
    }
    for (const index of spec.used) group.servers.add(index);
    group.specs.push(spec.name);
  }
  return groups.map((group) => group.specs.sort());
}

export default defineConfig({
  testDir: "tests",
  // Every test edits the same site on disk, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    // Lets environments with a preinstalled browser use it instead of `playwright install`.
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {},
  },
  projects: [
    { name: "chromium", use: {} },
    // The admin address's guards, in every browser engine, since each loads pages its own way, and the registry's
    // blocks with Preact, which each runs its own way too.
    ...(["firefox", "webkit"] as const).map((name) => ({
      name,
      testMatch: ["admin-domain.spec.ts", "preact.spec.ts"],
      use: {
        ...devices[name === "firefox" ? "Desktop Firefox" : "Desktop Safari"],
        viewport: { width: 1440, height: 900 },
        launchOptions: {},
      },
    })),
  ],
  webServer: serversFor(process.argv.slice(2)),
});
