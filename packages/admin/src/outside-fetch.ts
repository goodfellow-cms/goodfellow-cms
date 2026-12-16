/**
 * Fetches a file from another site, such as a WordPress site being imported or a media storage plugin's copies,
 * without the person's cookies or the admin panel's address, so an address chosen by whoever made an export file or
 * runs that site can't read the site's own signed-in pages into its media. With `elsewhere`, it refuses the admin
 * panel's own origin, before asking and after any redirect.
 */
export async function fetchOutside(
  url: string,
  init: RequestInit = {},
  {
    elsewhere = false,
    origin = globalThis.location?.origin,
    fetcher = (input, options) => globalThis.fetch(input, options),
  }: { elsewhere?: boolean; origin?: string; fetcher?: typeof fetch } = {},
): Promise<Response> {
  const own = (address: string) => {
    try {
      return origin !== undefined && new URL(address, origin).origin === origin;
    } catch {
      return false;
    }
  };
  if (elsewhere && own(url)) throw new Error("That address is this site's own.");
  const response = await fetcher(url, { ...init, credentials: "omit", referrerPolicy: "no-referrer" });
  if (elsewhere && response.url && own(response.url)) throw new Error("That address led to this site's own.");
  return response;
}

/** An answer's file, read no further than `limit` bytes: `undefined` for a larger one, which is given up on there. */
export async function limitedBlob(response: Response, limit: number): Promise<Blob | undefined> {
  if (Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel().catch(() => {});
    return undefined;
  }
  const reader = response.body?.getReader();
  if (!reader) return new Blob([]);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    read += value.byteLength;
    if (read > limit) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    parts.push(value);
  }
  return new Blob(parts, { type: response.headers.get("content-type") ?? "" });
}
