/**
 * Digests the admin panel's build embedded, by name, or `undefined` where there are none to check against, such as
 * where a build bundled the admin panel's source without them: never an empty list, `null`, or a value that isn't a
 * digest, which would let what's checked against them through unchecked.
 */
export function embeddedDigests(value: unknown): Record<string, string> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (
    entries.length === 0 ||
    entries.some(([, digest]) => typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest))
  )
    return undefined;
  return Object.fromEntries(entries) as Record<string, string>;
}
