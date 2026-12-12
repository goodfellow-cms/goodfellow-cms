import type { SiteEnv } from "./env.ts";

/** What a request counts as where the host gives no address: all of them count as one. */
export const UNKNOWN_ADDRESS = "unknown";

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/**
 * A visitor's network address as `header`'s value gives it, read as Better Auth reads it for sign-in's own limits: one
 * address, never a list such as `x-forwarded-for`'s, whose first entries the visitor sends, so they could give a new
 * one with every try; IPv4 as written, and IPv6 by its first 64 bits, which one connection usually has all of.
 * `undefined` for anything else.
 */
export function readAddress(value: string | null | undefined): string | undefined {
  const address = value?.trim();
  if (!address || address.includes(",")) return undefined;
  if (IPV4.test(address)) return address;
  if (!address.includes(":") || !/^[0-9a-f:.]+$/i.test(address)) return undefined;
  let host: string;
  try {
    // The URL parser checks an IPv6 address and writes it one way, with IPv4 written into its last 32 bits as hex.
    host = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  } catch {
    return undefined;
  }
  const [left = "", right] = host.split("::");
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const groups = right === undefined ? head : [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail];
  // An IPv4 address written in IPv6 (`::ffff:192.0.2.1`) is that IPv4 address.
  if (groups.slice(0, 5).every((group) => group === "0") && groups[5] === "ffff") {
    const [high = 0, low = 0] = groups.slice(6).map((group) => Number.parseInt(group, 16));
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

let warned = false;

/**
 * What a request's tries are counted by for the site's own limits (signing up, making the first admin): an HMAC of the
 * visitor's address from `CLIENT_IP_HEADER`, a header the host sets itself, keyed with `BETTER_AUTH_SECRET`, so the
 * database keeps no address, not even one a copy of it could work out by hashing every IPv4 address there is, and
 * nothing a visitor writes becomes part of a row's id. Without that header, or where it holds no single address, every
 * request counts as one (`UNKNOWN_ADDRESS`), which anyone could use up for everyone, so outside development the site
 * says so once in its logs.
 */
export async function clientAddress(siteEnv: SiteEnv, request: Request): Promise<string> {
  const address = siteEnv.CLIENT_IP_HEADER ? readAddress(request.headers.get(siteEnv.CLIENT_IP_HEADER)) : undefined;
  if (address === undefined) {
    if (!warned && process.env.NODE_ENV === "production") {
      warned = true;
      console.warn(
        siteEnv.CLIENT_IP_HEADER
          ? `A request's ${siteEnv.CLIENT_IP_HEADER} header held no single network address, so sign-ups and setup tries from it count together with every other such request.`
          : "CLIENT_IP_HEADER isn't set, so every visitor's sign-ups and setup tries count as one visitor's. Set it to the header your host sets to the visitor's address, as the README says.",
      );
    }
    return UNKNOWN_ADDRESS;
  }
  const secret = siteEnv.BETTER_AUTH_SECRET;
  // Signing in needs it too (lib/auth.ts's `sessionSecret()`), so a site without one can't sign anyone up anyway.
  if (!secret) throw new Error("Set BETTER_AUTH_SECRET, which keys what the site keeps of visitors' addresses.");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(`client-address.${address}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
