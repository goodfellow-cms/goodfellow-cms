/**
 * The parts of `pnpm run setup` (`scripts/setup.mjs`) that don't touch the
 * computer: the GitHub Apps' manifests, the page that sends them to GitHub,
 * turning GitHub's answer into the worker's secrets, and changing
 * `wrangler.jsonc`. GitHub's app manifest flow creates an app from a manifest
 * and gives back its id, keys, and secret, so nothing is copied by hand.
 */
import type { Permissions } from "./github.js";
import { PERMISSIONS } from "./worker.js";

export type AppKind = "edit" | "owner";

export const APP_KINDS: AppKind[] = ["edit", "owner"];

/** The secrets' prefixes in `wrangler.jsonc` and the worker's settings. */
const PREFIX: Record<AppKind, string> = { edit: "EDIT", owner: "OWNER" };

/** What each app may do: everything the worker asks for in its tokens, since a token can't have more than its app. */
export function appPermissions(kind: AppKind): Permissions {
  const purposes = kind === "edit" ? [PERMISSIONS.edit] : [PERMISSIONS.owner, PERMISSIONS.setup];
  const permissions: Permissions = {};
  for (const purpose of purposes) {
    for (const [name, level] of Object.entries(purpose)) {
      if (permissions[name] !== "write") permissions[name] = level;
    }
  }
  return permissions;
}

export interface ManifestOptions {
  kind: AppKind;
  name: string;
  /** The worker's address, such as `https://sign-in.your-name.workers.dev`. */
  worker: string;
  /** Where GitHub sends the browser back to once the app is created. */
  redirect: string;
  /** Whether any account can install it, or only the one that owns it. */
  public: boolean;
  homepage?: string;
}

const DESCRIPTIONS: Record<AppKind, string> = {
  edit: "Signs editors in to Goodfellow sites' admin panels, which can then change the site's files.",
  owner:
    "Lets the owners of Goodfellow sites change who edits them and their GitHub Pages settings, and create new sites.",
};

/** A GitHub App manifest, as GitHub's "Create a GitHub App from a manifest" takes it. */
export function appManifest(options: ManifestOptions) {
  const worker = options.worker.replace(/\/$/, "");
  return {
    name: options.name,
    url: options.homepage ?? "https://goodfellowcms.com/",
    description: DESCRIPTIONS[options.kind],
    // The worker needs no events, but GitHub wants an address for them.
    hook_attributes: { url: worker, active: false },
    redirect_url: options.redirect,
    callback_urls: [`${worker}/github/callback`],
    // Installing signs the person in too, so a site's first sign-in installs the app.
    request_oauth_on_install: true,
    public: options.public,
    default_permissions: appPermissions(options.kind),
    default_events: [] as string[],
  };
}

/** Where to post a manifest: the person's own settings, or an organization's. */
export function manifestAction(state: string, organization?: string, web = "https://github.com"): string {
  const base = organization
    ? `${web}/organizations/${encodeURIComponent(organization)}/settings/apps/new`
    : `${web}/settings/apps/new`;
  return `${base}?${new URLSearchParams({ state })}`;
}

/** What GitHub gives back for a created app. */
export interface CreatedApp {
  id: number;
  slug: string;
  client_id: string;
  client_secret: string;
  pem: string;
  html_url?: string;
  /** The account or organization it belongs to. */
  owner?: { login: string };
}

/**
 * What to show the person about an app GitHub created, before its keys are saved, so an app made in someone else's
 * account (by a page that sent this computer's setup page a code of its own) isn't saved unnoticed.
 */
export function createdAppSummary(app: CreatedApp): string {
  const address = app.html_url ?? app.slug;
  return app.owner?.login ? `${address}, owned by ${app.owner.login}` : `${address}, whose owner GitHub didn't say`;
}

/**
 * The name of the cookie the setup page on `port` sets, which GitHub's way back to it must carry. Browsers keep
 * cookies by name, not port, so each page's has a name of its own, and the sign-in service's and the connector's
 * setups can run at once in one browser.
 */
export function setupCookieName(port: number): string {
  return `goodfellow_setup_${port}`;
}

/** The `Set-Cookie` header giving the setup page's browser its value. */
export function setupCookie(value: string, port: number): string {
  return `${setupCookieName(port)}=${value}; HttpOnly; SameSite=Lax; Path=/`;
}

/** Whether a request's `Cookie` header holds the setup page's value. */
export function hasSetupCookie(header: string | undefined, value: string, port: number): boolean {
  const name = setupCookieName(port);
  for (const pair of (header ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at > 0 && pair.slice(0, at).trim() === name && pair.slice(at + 1).trim() === value) return true;
  }
  return false;
}

/** What the setup page on this computer does with a request. */
export type SetupRequestAnswer = "serve" | "to-ip" | "wrong-host" | "no-cookie" | "no-key" | "taken";

/**
 * Checks a request to the setup page `pnpm run setup` serves on 127.0.0.1. A website can point a name of its own at
 * this computer (DNS rebinding), and its pages are then same-origin with this one, so they could read the page, its
 * state among it, and send codes of apps made in their own account: the page answers only under the name it's opened
 * at (`127.0.0.1:<port>`, or `localhost:<port>`, which it sends there, since the cookie belongs to one name), and
 * GitHub's way back (`/created…`) only with the cookie the page set, so only the browser that opened it. The page hands
 * that cookie out once (`given` once it has), and only to a request with the `key` in the address the setup opens
 * (`?key=`), so another program on this computer can't ask for the page, with its state and cookie, before the browser
 * or after it.
 */
export function setupRequest(
  request: { host?: string; cookie?: string; path: string; key?: string | null },
  { port, cookie, key, given = false }: { port: number; cookie: string; key?: string; given?: boolean },
): SetupRequestAnswer {
  if (request.host === `localhost:${port}`) return "to-ip";
  if (request.host !== `127.0.0.1:${port}`) return "wrong-host";
  if (hasSetupCookie(request.cookie, cookie, port)) return "serve";
  if (request.path.startsWith("/created")) return "no-cookie";
  if (given) return "taken";
  if (key !== undefined && request.key !== key) return "no-key";
  return "serve";
}

/** What the setup page sends for a request it doesn't serve, and what the terminal says about it, if anything. */
export interface SetupRefusal {
  status: number;
  headers: Record<string, string>;
  body: string;
  /** For the terminal, since the person may be looking there rather than at the browser. */
  problem?: string;
  /** The app the problem is about, `edit` or `owner`, where each time it comes means GitHub created that app. */
  app?: string;
}

/**
 * `setupRequest()`'s answer as the setup scripts send it, or `undefined` for a request the page serves, so both
 * scripts answer the same. A request under another name says nothing in the terminal, since any website can send them.
 */
export function setupRefusal(
  request: { host?: string; cookie?: string; path: string; key?: string | null },
  options: { port: number; cookie: string; key?: string; given?: boolean },
): SetupRefusal | undefined {
  const answer = setupRequest(request, options);
  const address = `http://127.0.0.1:${options.port}/`;
  const headers = { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" };
  if (answer === "to-ip") {
    // The same address under the page's own name, with the key it was opened with.
    const location = request.key ? `${address}?key=${encodeURIComponent(request.key)}` : address;
    return { status: 303, headers: { location, "cache-control": "no-store" }, body: "" };
  }
  if (answer === "wrong-host") return { status: 403, headers, body: `This page answers only at ${address}\n` };
  if (answer === "no-cookie") {
    const problem = `GitHub came back to a browser that didn't open ${address}, so the app's keys weren't taken. Delete the app GitHub just created (in its settings, under Advanced), then create it again from ${address} in the browser that opened it, with cookies allowed.`;
    const app = /^\/created\/(edit|owner)$/.exec(request.path)?.[1];
    return { status: 403, headers, body: `${problem}\n`, problem, ...(app && { app }) };
  }
  if (answer === "no-key") {
    const problem = `${address} opens only from the whole address the setup printed in the terminal, with its key. Open that address.`;
    return { status: 403, headers, body: `${problem}\n`, problem };
  }
  if (answer === "taken") {
    const problem = `${address} was opened already, and shows only in the browser window that opened it, which keeps a cookie for it. Go on in that window. If none has it, as when this browser is a private window or blocks cookies for 127.0.0.1, stop this and run the setup again in a browser that keeps cookies.`;
    return { status: 403, headers, body: `${problem}\n`, problem };
  }
  return undefined;
}

/**
 * Gives each refused request's problem for the terminal the first time it comes, and nothing after, so a program asking
 * again and again, or reloads in another browser, don't push the setup's own messages out of view. A problem about one
 * of the apps is told once for each app, since each is an app GitHub created that the person has to delete.
 */
export function problemsToTell(): (refusal: SetupRefusal) => string | undefined {
  const told = new Set<string>();
  return ({ problem, app }) => {
    const key = `${app ?? ""} ${problem}`;
    if (!problem || told.has(key)) return undefined;
    told.add(key);
    return problem;
  };
}

/** Turns the code GitHub came back with into the app's details. Each code works once, within an hour. */
export async function convertManifest(
  code: string,
  fetcher: typeof fetch = fetch,
  api = "https://api.github.com",
): Promise<CreatedApp> {
  const response = await fetcher(`${api}/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: "POST",
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
  });
  if (!response.ok) {
    throw new Error(`GitHub didn't give the app's details (${response.status}). Try creating the app again.`);
  }
  const app = (await response.json()) as Partial<CreatedApp>;
  if (!app.id || !app.slug || !app.client_id || !app.client_secret || !app.pem) {
    throw new Error("GitHub's answer didn't include the app's keys. Try creating the app again.");
  }
  return app as CreatedApp;
}

/** The worker's secrets for an app. */
export function appSecrets(kind: AppKind, app: CreatedApp): Record<string, string> {
  const prefix = PREFIX[kind];
  return {
    [`${prefix}_APP_ID`]: String(app.id),
    [`${prefix}_CLIENT_ID`]: app.client_id,
    [`${prefix}_CLIENT_SECRET`]: app.client_secret,
    [`${prefix}_PRIVATE_KEY`]: app.pem,
  };
}

/** The setting naming an app's slug, which the worker links to its install page with. */
export function slugVar(kind: AppKind): string {
  return `${PREFIX[kind]}_APP_SLUG`;
}

/** The secrets an app needs, to tell whether the worker already has it. */
export function hasAppSecrets(kind: AppKind, secrets: string[]): boolean {
  const prefix = PREFIX[kind];
  return ["APP_ID", "CLIENT_ID", "CLIENT_SECRET", "PRIVATE_KEY"].every((name) => secrets.includes(`${prefix}_${name}`));
}

/** A key for sealing sessions: 32 random bytes, in base64. */
export function newSessionKey(): string {
  let binary = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(32))) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Whether setup gives the worker a new `SESSION_KEY`: where it has none, and where it has new apps, since the sessions
 * sealed for the apps it had shouldn't work with the new ones. Otherwise it keeps the key, which would sign everyone
 * out.
 */
export function needsNewSessionKey(secrets: string[], createdApps: boolean): boolean {
  return createdApps || !secrets.includes("SESSION_KEY");
}

/** Reads a setting from `wrangler.jsonc`'s `vars`. */
export function readVar(config: string, name: string): string | undefined {
  const match = config.match(new RegExp(`"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`));
  return match ? (JSON.parse(match[1] as string) as string) : undefined;
}

/** Changes settings in `wrangler.jsonc`'s `vars`, keeping its comments and layout. Every setting must be there already. */
export function withVars(config: string, vars: Record<string, string>): string {
  let changed = config;
  for (const [name, value] of Object.entries(vars)) {
    const pattern = new RegExp(`("${name}"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"`);
    if (!pattern.test(changed)) throw new Error(`wrangler.jsonc has no ${name} setting.`);
    changed = changed.replace(pattern, (_, key: string) => `${key}${JSON.stringify(value)}`);
  }
  return changed;
}

/**
 * The worker's address, from the lines Wrangler writes to `WRANGLER_OUTPUT_FILE_PATH`: its custom domain, which
 * the owner chose, then its `workers.dev` address, or else the first `https://` one. Wrangler gives a custom
 * domain without `https://`, as `sign-in.example.org (custom domain)`, and a route as a pattern with a path, such as
 * `example.org/sign-in/*`, which isn't an address.
 */
export function deployedAddress(output: string): string | undefined {
  const targets: string[] = [];
  for (const line of output.split("\n")) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as { type?: string; targets?: unknown };
      if (entry.type === "deploy" && Array.isArray(entry.targets)) {
        targets.push(...entry.targets.filter((target): target is string => typeof target === "string"));
      }
    } catch {
      // Not one of Wrangler's lines.
    }
  }
  const domains = targets
    .map((target) => /^(\S+) \(custom domain\)$/.exec(target.trim())?.[1]?.toLowerCase())
    .filter((domain): domain is string => domain !== undefined && isHostname(domain))
    .map((domain) => `https://${domain}`);
  const addresses = targets
    .map((target) => target.trim())
    .filter((target) => /^https:\/\/[^\s/]+\/?$/.test(target))
    .map((address) => address.replace(/\/$/, ""));
  return domains[0] ?? addresses.find((address) => address.endsWith(".workers.dev")) ?? addresses[0];
}

/** Whether `name` is a host's name with a dot in it: labels of letters, digits, and inner hyphens. */
function isHostname(name: string): boolean {
  const labels = name.split(".");
  return labels.length > 1 && labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] as string,
  );
}

const APP_TITLES: Record<AppKind, string> = { edit: "the editors' app", owner: "the owners' app" };

export interface SetupPageOptions {
  /** The app to create next, or none once both are. */
  next?: { kind: AppKind; action: string; manifest: ReturnType<typeof appManifest> };
  created: Partial<Record<AppKind, CreatedApp>>;
  problem?: string;
}

/** The page the setup script opens, which posts each app's manifest to GitHub in turn. */
export function setupPage(options: SetupPageOptions): string {
  const done = APP_KINDS.filter((kind) => options.created[kind]).map(
    (kind) =>
      `<li>Created ${APP_TITLES[kind]}, <strong>${escapeHtml(options.created[kind]?.slug ?? "")}</strong>.</li>`,
  );
  const body = options.next
    ? `<p>Next, create ${APP_TITLES[options.next.kind]}. GitHub shows its settings, filled in already: check the name, which people will see when they sign in, and choose <strong>Create GitHub App</strong>.</p>
<form method="post" action="${escapeHtml(options.next.action)}">
<input type="hidden" name="manifest" value="${escapeHtml(JSON.stringify(options.next.manifest))}">
<button type="submit">Create ${APP_TITLES[options.next.kind]} on GitHub</button>
</form>`
    : "<p><strong>Both apps are created.</strong> You can close this page and go back to the terminal.</p>";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Set up the sign-in service</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; max-width: 36rem; margin: 3rem auto; padding: 0 1rem; color: #1f2328; background: #fff; }
button { font: inherit; padding: 0.5rem 1rem; border-radius: 6px; border: 1px solid #1f883d; background: #1f883d; color: #fff; cursor: pointer; }
.problem { color: #b42318; }
@media (prefers-color-scheme: dark) { body { color: #e6edf3; background: #0d1117; } .problem { color: #ff7b72; } }
</style>
</head>
<body>
<h1>Set up the sign-in service</h1>
<p>The sign-in service needs two GitHub Apps: one that signs editors in, and one for owners, which can change who edits a site and its settings.</p>
${done.length ? `<ul>${done.join("")}</ul>` : ""}
${options.problem ? `<p class="problem">${escapeHtml(options.problem)}</p>` : ""}
${body}
</body>
</html>
`;
}
