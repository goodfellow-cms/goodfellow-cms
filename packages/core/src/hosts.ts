/**
 * Addresses that aren't another site's: this computer, and the private
 * networks around it. Builds read other sites' calendars and feeds, which
 * editors name, and those reads run on CI's and developers' computers, so
 * they must never reach what only those computers can. Names are read as
 * `new URL()` spells them, so `0x7f.1` and `2130706433` are already
 * `127.0.0.1`; names that only DNS says are private can't be told from here.
 */

import { trimChars } from "./trim.js";

function ipv4(host: string): number[] | undefined {
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) return undefined;
  const bytes = parts.map(Number);
  return bytes.every((byte) => byte <= 255) ? bytes : undefined;
}

/** An IPv6 address's IPv4 one, where it's IPv4-mapped (`[::ffff:7f00:1]`, `[::ffff:127.0.0.1]`). */
function mappedIpv4(host: string): number[] | undefined {
  const dotted = /^\[::ffff:(\d+\.\d+\.\d+\.\d+)\]$/.exec(host);
  if (dotted?.[1]) return ipv4(dotted[1]);
  const hex = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(host);
  if (!hex?.[1] || !hex[2]) return undefined;
  const high = Number.parseInt(hex[1], 16);
  const low = Number.parseInt(hex[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255];
}

function hostName(host: string): string {
  return trimChars(host.toLowerCase(), ".", { start: false });
}

/** Whether a host name is this computer: `localhost` and its subdomains, `127.0.0.0/8`, `0.0.0.0`, `[::1]`, `[::]`. */
export function isLoopbackHost(input: string): boolean {
  const host = hostName(input);
  if (host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || host === "[::]") return true;
  const v4 = ipv4(host) ?? mappedIpv4(host);
  return v4 !== undefined && (v4[0] === 127 || v4.every((byte) => byte === 0));
}

/**
 * An IPv6 address in brackets, as `new URL()` and `asHost()` write it, as its
 * eight 16-bit groups, with a zone (`%eth0`) left out and a dotted IPv4 end
 * read as two groups; `undefined` for anything else.
 */
function ipv6Groups(host: string): number[] | undefined {
  const inside = /^\[([0-9a-f:.]+)(?:%[^\]]*)?\]$/.exec(host)?.[1];
  if (!inside) return undefined;
  let text = inside;
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  let tail: number[] = [];
  if (dotted?.[1]) {
    const v4 = ipv4(dotted[1]);
    if (!v4 || !text.endsWith(`:${dotted[1]}`)) return undefined;
    tail = [((v4[0] ?? 0) << 8) | (v4[1] ?? 0), ((v4[2] ?? 0) << 8) | (v4[3] ?? 0)];
    text = text.slice(0, -dotted[1].length - 1) || ":";
    if (text.endsWith(":") && !text.endsWith("::")) text = `${text}:`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return undefined;
  const read = (part: string | undefined) => (part ? part.split(":") : []);
  const head = read(halves[0]);
  const rest = read(halves[1]);
  if (![...head, ...rest].every((group) => /^[0-9a-f]{1,4}$/.test(group))) return undefined;
  const missing = 8 - head.length - rest.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return undefined;
  const groups = [...head, ...Array(Math.max(0, missing)).fill("0"), ...rest].map((group) =>
    Number.parseInt(group, 16),
  );
  return [...groups, ...tail];
}

/** The IPv4 address the last two of an IPv6 address's groups spell. */
const lastIpv4 = (groups: number[]) => {
  const [high = 0, low = 0] = groups.slice(6);
  return [high >> 8, high & 255, low >> 8, low & 255];
};

/** Whether an IPv4 address is this computer, a private network's, or not one on the internet. */
function isPrivateIpv4([a = 0, b = 0]: number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/**
 * Whether a host name is this computer or a private network's address:
 * loopback, `0.0.0.0/8`, `10/8`, `172.16/12`, `192.168/16`, link-local
 * (`169.254/16`, where clouds keep their metadata), shared (`100.64/10`),
 * benchmarking (`198.18/15`), multicast and reserved (`224/3`) IPv4
 * addresses, and every IPv6 address outside global unicast (`2000::/3`),
 * reading the IPv4 address in one that carries one: IPv4-mapped and
 * compatible (`::ffff:a.b.c.d`, `::a.b.c.d`), NAT64 (`64:ff9b::/96`), and
 * 6to4 (`2002::/16`). NAT64's local-use `64:ff9b:1::/48` is private too.
 */
export function isPrivateHost(input: string): boolean {
  if (isLoopbackHost(input)) return true;
  const host = hostName(input);
  const v4 = ipv4(host) ?? mappedIpv4(host);
  if (v4) return isPrivateIpv4(v4);
  const groups = ipv6Groups(host);
  if (!groups) return false;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0] = groups;
  const zeros = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  // IPv4-mapped and IPv4-compatible.
  if (zeros && (g5 === 0xffff || g5 === 0)) return isPrivateIpv4(lastIpv4(groups));
  if (g0 === 0x64 && g1 === 0xff9b) {
    return g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 ? isPrivateIpv4(lastIpv4(groups)) : true;
  }
  if (g0 === 0x2002) return isPrivateIpv4([g1 >> 8, g1 & 255, g2 >> 8, g2 & 255]);
  return g0 >> 13 !== 0b001;
}

/** Why another site's file couldn't be read, in plain words. */
export class RemoteFileError extends Error {
  override name = "RemoteFileError";
}

/** The part of `fetch`'s answer `readRemoteText()` uses. */
interface RemoteResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null;
}

export type RemoteFetch = (
  url: string,
  init: { headers: Record<string, string>; redirect: "manual"; signal?: unknown },
) => Promise<RemoteResponse>;

export interface RemoteTextOptions {
  /** What the file is, for errors: "calendar", "feed". */
  what: string;
  accept: string;
  /** The most bytes read; anything larger is refused. */
  limit: number;
  fetch?: RemoteFetch;
  /** How long to wait for an answer, in milliseconds. */
  timeout?: number;
  /** A host the person chose themselves, such as the site being imported, which may be on their network. */
  trusted?: string;
}

const MAX_REDIRECTS = 5;

/**
 * An address another site's file may be read from: `https://`, on a host
 * that isn't this computer or a private network's, unless it's `trusted`, a
 * host the person chose themselves, which may be either, over `http://` too.
 */
function remoteUrl(address: string, what: string, trusted?: string): URL {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new RemoteFileError(`The ${what}'s address isn't a web address.`);
  }
  if (url.username || url.password) throw new RemoteFileError(`The ${what}'s address can't hold a password.`);
  if (trusted !== undefined && url.hostname === trusted && /^https?:$/.test(url.protocol)) return url;
  if (url.protocol !== "https:") throw new RemoteFileError(`The ${what}'s address must start with https://.`);
  if (isPrivateHost(url.hostname)) {
    throw new RemoteFileError(
      `The ${what}'s address is on this computer or a private network, which builds never read.`,
    );
  }
  return url;
}

/**
 * Another site's text file, as builds read calendars and feeds: only from
 * `https://` addresses that aren't this computer's or a private network's,
 * following at most a few redirects, each checked the same way, and reading
 * no more than `limit` bytes.
 */
export async function readRemoteText(address: string, options: RemoteTextOptions): Promise<string> {
  const response = await remoteResponse(address, options);
  const { TextDecoder: Decoder } = globalThis as unknown as {
    TextDecoder: new () => { decode(bytes: Uint8Array, options?: { stream: boolean }): string };
  };
  const decoder = new Decoder();
  let text = "";
  await readLimited(response, options, (bytes) => {
    text += decoder.decode(bytes, { stream: true });
  });
  return text + decoder.decode(new Uint8Array());
}

export interface RemoteBytesOptions extends Omit<RemoteTextOptions, "accept"> {
  accept?: string;
}

/** Another site's file as bytes, by `readRemoteText()`'s rules, apart from a host the person chose (`trusted`). */
export async function readRemoteBytes(address: string, options: RemoteBytesOptions): Promise<Uint8Array> {
  const response = await remoteResponse(address, { ...options, accept: options.accept ?? "*/*" });
  const parts: Uint8Array[] = [];
  await readLimited(response, options, (bytes) => {
    parts.push(bytes);
  });
  const result = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

/** The answer to `address`, following redirects that `remoteUrl()` allows, once it says it isn't too large. */
async function remoteResponse(address: string, options: RemoteTextOptions): Promise<RemoteResponse> {
  const fetcher = options.fetch ?? (globalThis as unknown as { fetch: RemoteFetch }).fetch;
  const timeout = (globalThis as unknown as { AbortSignal: { timeout(ms: number): unknown } }).AbortSignal.timeout(
    options.timeout ?? 20_000,
  );
  let url = remoteUrl(address, options.what, options.trusted);
  for (let redirects = 0; ; redirects++) {
    const response = await fetcher(url.href, {
      headers: { accept: options.accept },
      redirect: "manual",
      signal: timeout,
    });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (location) {
      await response.body?.getReader().cancel();
      if (redirects >= MAX_REDIRECTS) throw new RemoteFileError(`The ${options.what}'s address redirects too often.`);
      url = remoteUrl(new URL(location, url).href, options.what, options.trusted);
      continue;
    }
    if (!response.ok) throw new RemoteFileError(`The ${options.what}'s address answered ${response.status}.`);
    const length = Number(response.headers.get("content-length"));
    if (length > options.limit) {
      await response.body?.getReader().cancel();
      throw new RemoteFileError(`The ${options.what} is too large to read.`);
    }
    return response;
  }
}

/** Reads an answer's body a piece at a time, stopping once it's more than `limit` bytes. */
async function readLimited(
  response: RemoteResponse,
  options: { what: string; limit: number },
  take: (bytes: Uint8Array) => void,
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) return;
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    if (!value) continue;
    read += value.byteLength;
    if (read > options.limit) {
      await reader.cancel();
      throw new RemoteFileError(`The ${options.what} is too large to read.`);
    }
    take(value);
  }
}

/**
 * The address of a git host or sign-in service given in a site's config, such as a GitLab of an organization's own,
 * which tokens are sent to: `https://` only (`http://` only for this computer, for tests), with no name, password,
 * query, or fragment that would send them anywhere else, and no trailing slash. Throws, naming `option`, otherwise.
 */
export function hostAddress(value: string, option: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${option} isn't an address: ${value}`);
  }
  const local = isLoopbackHost(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error(`${option} must be an https:// address: ${value}`);
  }
  // An empty query or fragment (`https://host?`) isn't in `search` or `hash`, but still turns what's added after
  // the address into a query.
  if (url.username || url.password || url.href.includes("?") || url.href.includes("#")) {
    throw new Error(`${option} must be only an address, with no name, password, query, or fragment: ${value}`);
  }
  return trimChars(url.href, "/", { start: false });
}
