/**
 * What a visitor's network address, as Cloudflare gives it in `cf-connecting-ip`, is counted by: IPv4 as it is, and
 * IPv6 by its first 64 bits, since one connection usually has every address that starts with them. Anything that isn't
 * an address counts as one, `unknown`.
 */
export function countedAddress(value: string | null): string {
  const address = value?.trim() ?? "";
  if (/^[\d.]{7,15}$/.test(address)) return address;
  if (!/^[0-9a-f:.]+$/i.test(address)) return "unknown";
  let host: string;
  try {
    // The URL parser checks an IPv6 address and writes it one way, with IPv4 in its last 32 bits as hex.
    host = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  } catch {
    return "unknown";
  }
  const [left = "", right] = host.split("::");
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const groups = right === undefined ? head : [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail];
  // IPv4 written as IPv6 (`::ffff:192.0.2.1`) is one address, not one of a connection's many.
  if (groups.slice(0, 5).every((group) => group === "0") && groups[5] === "ffff") return host;
  return `${groups.slice(0, 4).join(":")}::/64`;
}
