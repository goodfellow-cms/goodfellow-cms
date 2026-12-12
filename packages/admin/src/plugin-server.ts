/**
 * The address a plugin's frame asks its server module at, or `undefined` where
 * `path` would leave the plugin's own addresses: `..` in any spelling (browsers
 * read `%2e%2e` as `..`), encoded slashes, backslashes, and other origins.
 */
export function pluginServerAddress(
  base: string,
  id: string,
  path: string,
  relativeTo: string = location.href,
): string | undefined {
  if (/%2e|%2f|%5c|\\/i.test(path) || /^[a-z][a-z\d+.-]*:/i.test(path)) return undefined;
  const segments = path.split(/[?#]/, 1)[0]?.split("/") ?? [];
  if (segments.some((segment) => segment === "." || segment === "..")) return undefined;
  const prefix = new URL(`${base.replace(/\/+$/, "")}/${encodeURIComponent(id)}/`, relativeTo);
  const url = new URL(path.replace(/^\/+/, ""), prefix);
  return url.origin === prefix.origin && url.pathname.startsWith(prefix.pathname) ? url.href : undefined;
}

/** What a plugin's frame asked its server, as `pluginHandlers()` checked it. */
export interface PluginServerRequest {
  method: string;
  headers: Record<string, string>;
  body?: string;
}

/**
 * Asks a plugin's server module, as the signed-in person, at an address `pluginServerAddress()` gave. Redirects
 * aren't followed, since the browser would send the person's cookies and the admin panel's request header wherever
 * one pointed, past the plugin's own addresses: the frame gets a 502 for one instead.
 */
export async function askPluginServer(
  address: string,
  request: PluginServerRequest,
  appHeader: string,
  fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<{ status: number; body: string }> {
  const response = await fetcher(address, {
    method: request.method,
    headers: { ...request.headers, [appHeader]: "1" },
    ...(request.body !== undefined && { body: request.body }),
    credentials: "same-origin",
    cache: "no-store",
    redirect: "manual",
  });
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return { status: 502, body: "" };
  }
  return { status: response.status, body: await response.text() };
}
