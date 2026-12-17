/**
 * Where a package's release was built, from the provenance npm keeps for it,
 * and whether an update to a plugin or theme the site already has may be
 * installed before it's `RELEASE_AGE_DAYS` old: only when the new release was
 * built by the same repository and workflow as the release installed. The
 * wait is for releases published with a stolen token, which come from
 * somewhere else; a version number proves nothing, so provenance is all that
 * counts. Nothing here checks a signature: the admin panel reads what a
 * release says to offer the choice, and the site's build checks it
 * (`verifiedSource()` in `@goodfellow-cms/core/node`), since a browser can
 * lie.
 */

import { z } from "zod";
import { trimChars } from "./trim.js";
import { compareReleases, NPM_REGISTRY } from "./updates.js";

/** The predicate type of npm's build provenance, SLSA's. */
export const SLSA_PROVENANCE = "https://slsa.dev/provenance/v1";

/** Where a release was built: its source repository and the workflow file that built it. */
export interface ProvenanceSource {
  /** The repository's address, as `normalizedRepository()` spells it. */
  repository: string;
  /** The workflow file, in the repository, such as `.github/workflows/release.yml`. */
  workflow: string;
  /**
   * The git ref it was built from, such as `refs/heads/main` or
   * `refs/tags/v1.2.0`, where that's known. Where a source to compare with
   * names one, a release must have been built from it (`sameRef()`).
   */
  ref?: string;
}

export const provenanceSourceSchema = z.object({
  repository: z.string().min(1),
  workflow: z.string().min(1),
  ref: z.string().min(1).optional(),
});

/**
 * In an install record: the release was installed before it was old enough,
 * as an update from `from`, both built by `repository` and `workflow`, which
 * the site's build checks before it uses the release.
 */
export const earlyInstallSchema = provenanceSourceSchema.extend({ from: z.string().min(1) });
export type EarlyInstallRecord = z.output<typeof earlyInstallSchema>;

/** What a release's provenance statement says, unchecked. */
export interface ProvenanceStatement extends ProvenanceSource {
  /** The repository's address as the statement writes it, as the signing certificate names it. */
  repositoryUrl: string;
  /** The git ref it was built from, such as `refs/heads/main`. */
  ref?: string;
  /** The package and release it's about, as a package URL: `pkg:npm/name@1.2.3`. */
  subjects: { name: string; sha512?: string }[];
}

/** A release's provenance, as npm's attestations endpoint answers it: the Sigstore bundle and what it says. */
export interface ProvenanceAttestation {
  bundle: unknown;
  statement: ProvenanceStatement;
}

/** npm's address for a release's attestations. */
export function attestationsUrl(name: string, version: string): string {
  return `${NPM_REGISTRY}/-/npm/v1/attestations/${name.replaceAll("/", "%2F")}@${version}`;
}

/**
 * A repository's address spelled one way, so two spellings of one compare
 * equal: lowercase (GitHub's and GitLab's names don't tell case apart),
 * without `git+`, `.git`, or a trailing slash.
 */
export function normalizedRepository(url: string): string {
  return trimChars(url.trim().replace(/^git\+/, ""), "/", { start: false })
    .replace(/\.git$/, "")
    .toLowerCase();
}

/** The characters a tag's name ends in: its version, and a prerelease's and build's suffixes with their `-` and `+`. */
const SUFFIX_CHARACTER = /^[0-9A-Za-z.+-]$/;
const isDigit = (character: string | undefined) => character !== undefined && character >= "0" && character <= "9";

/**
 * A tag's form, without its numbers or a prerelease's or build's suffix: `refs/tags/v2.1.0-beta.1` → `refs/tags/vN.N.N`,
 * and `refs/tags/my-plugin-v1.2.3` → `refs/tags/my-plugin-vN.N.N`. The suffix is the part after the version: the first
 * run of numbers and dots with a dot in it that ends the name or a `-` or `+` follows, else a run that ends the name,
 * else the first run a `-` or `+` follows. Each run is read once, since a ref is the release's word.
 */
export function tagForm(ref: string): string {
  // Where the run of characters a tag's name ends in starts.
  let start = ref.length;
  while (start > 0 && SUFFIX_CHARACTER.test(ref.charAt(start - 1))) start--;
  let dotted: number | undefined;
  let ending: number | undefined;
  let plain: number | undefined;
  for (let at = start; at < ref.length && dotted === undefined; at++) {
    if (!isDigit(ref[at]) || isDigit(ref[at - 1]) || ref[at - 1] === ".") continue;
    let end = at;
    while (end < ref.length && (isDigit(ref[end]) || ref[end] === ".")) end++;
    if (end < ref.length && ref[end] !== "-" && ref[end] !== "+") continue;
    if (ref.slice(at, end).includes(".")) dotted = end;
    else if (end === ref.length) ending = end;
    else plain ??= end;
    at = end;
  }
  return ref.slice(0, dotted ?? ending ?? plain ?? ref.length).replace(/\d+/g, "N");
}

/**
 * Whether a release built from `ref` was built the way one from `expected`
 * was: from the same branch, or, where `expected` is a tag, from a tag of the
 * same form, such as `v2.1.0` after `v2.0.0`, since each release has a tag of
 * its own. A workflow file anyone who can push a branch can run there, so a
 * release from another branch, or from a tag that isn't a release's, is no
 * release of the repository's; a project that releases from tags relies on
 * the repository keeping its release tags to those who may release. Nothing
 * to compare with (`expected` unknown) passes; an unknown `ref` where one is
 * expected doesn't. A project that changes where it releases from is
 * installed when its release is old enough, as any other.
 */
export function sameRef(ref: string | undefined, expected: string | undefined): boolean {
  if (expected === undefined) return true;
  if (ref === undefined) return false;
  if (ref === expected) return true;
  return expected.startsWith("refs/tags/") && ref.startsWith("refs/tags/") && tagForm(ref) === tagForm(expected);
}

/**
 * Whether release `a` was built by the same repository and workflow file as
 * `b` says, and, where `b` names a ref, from it (`sameRef()`).
 */
export function sameSource(a: ProvenanceSource, b: ProvenanceSource): boolean {
  return (
    normalizedRepository(a.repository) === normalizedRepository(b.repository) &&
    a.workflow === b.workflow &&
    sameRef(a.ref, b.ref)
  );
}

function base64Text(text: string): string {
  const { atob, TextDecoder: Decoder } = globalThis as unknown as {
    atob(data: string): string;
    TextDecoder: new () => { decode(bytes: Uint8Array): string };
  };
  const binary = atob(text);
  return new Decoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/** The SLSA provenance among npm's attestations for a release, with what it says, or `undefined` without one. */
export function provenanceAttestation(answer: unknown): ProvenanceAttestation | undefined {
  const attestations = (answer as { attestations?: unknown } | null)?.attestations;
  if (!Array.isArray(attestations)) return undefined;
  for (const attestation of attestations) {
    const { predicateType, bundle } = (attestation ?? {}) as { predicateType?: unknown; bundle?: unknown };
    if (predicateType !== SLSA_PROVENANCE || !bundle || typeof bundle !== "object") continue;
    const payload = (bundle as { dsseEnvelope?: { payload?: unknown } }).dsseEnvelope?.payload;
    if (typeof payload !== "string") continue;
    let statement: {
      predicateType?: unknown;
      subject?: { name?: unknown; digest?: { sha512?: unknown } }[];
      predicate?: { buildDefinition?: { externalParameters?: { workflow?: Record<string, unknown> } } };
    };
    try {
      statement = JSON.parse(base64Text(payload));
    } catch {
      continue;
    }
    if (statement.predicateType !== SLSA_PROVENANCE) continue;
    const workflow = statement.predicate?.buildDefinition?.externalParameters?.workflow;
    if (typeof workflow?.repository !== "string" || typeof workflow.path !== "string") continue;
    return {
      bundle,
      statement: {
        repository: normalizedRepository(workflow.repository),
        repositoryUrl: workflow.repository,
        workflow: workflow.path,
        ...(typeof workflow.ref === "string" && { ref: workflow.ref }),
        subjects: (Array.isArray(statement.subject) ? statement.subject : []).flatMap((subject) =>
          typeof subject?.name === "string"
            ? [
                {
                  name: subject.name,
                  ...(typeof subject.digest?.sha512 === "string" && { sha512: subject.digest.sha512 }),
                },
              ]
            : [],
        ),
      },
    };
  }
  return undefined;
}

/** The part of `fetch` reading attestations uses. */
export type ProvenanceFetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Where a release says it was built, read from npm without checking its
 * signature, for the admin panel to offer installing it early; `undefined`
 * where it has no provenance or it can't be read.
 */
export async function readProvenanceSource(
  name: string,
  version: string,
  options: { fetch?: ProvenanceFetch } = {},
): Promise<ProvenanceSource | undefined> {
  const fetcher = options.fetch ?? (globalThis as unknown as { fetch: ProvenanceFetch }).fetch;
  try {
    const response = await fetcher(attestationsUrl(name, version));
    if (!response.ok) return undefined;
    const found = provenanceAttestation(await response.json());
    const { repository, workflow, ref } = found?.statement ?? {};
    return repository && workflow ? { repository, workflow, ...(ref && { ref }) } : undefined;
  } catch {
    return undefined;
  }
}

/** Why a release can't be installed before it's old enough. */
export type EarlyRefusal =
  /** The site doesn't have the package yet: first installs always wait. */
  | "not-installed"
  /** It isn't newer than the release installed. */
  | "not-newer"
  /** The release installed has no provenance, so nothing says where updates should come from. */
  | "installed-no-provenance"
  /** The new release has no provenance. */
  | "no-provenance"
  /** The new release was built by another repository. */
  | "other-repository"
  /** The new release was built by another workflow in the same repository. */
  | "other-workflow"
  /** The new release was built from another branch, or a tag of another form (`sameRef()`). */
  | "other-ref";

export type EarlyDecision = { early: true; source: ProvenanceSource } | { early: false; reason: EarlyRefusal };

/** An installed release, with where it was built, if it had provenance. */
export interface InstalledRelease {
  release: string;
  provenance?: ProvenanceSource;
}

/**
 * Whether a release of a plugin or theme may be installed before it's
 * `RELEASE_AGE_DAYS` old: only an update of one the site has, whose
 * installed release and the new one were both built by the same repository
 * and workflow, from the same branch or tags of the same form. The default is still to wait: this only says the owner may
 * choose not to, and the site's build checks it again.
 */
export function mayInstallEarly(
  installed: InstalledRelease | undefined,
  release: { version: string; provenance?: ProvenanceSource },
): EarlyDecision {
  if (!installed) return { early: false, reason: "not-installed" };
  if (compareReleases(release.version, installed.release) <= 0) return { early: false, reason: "not-newer" };
  if (!installed.provenance) return { early: false, reason: "installed-no-provenance" };
  if (!release.provenance) return { early: false, reason: "no-provenance" };
  if (normalizedRepository(release.provenance.repository) !== normalizedRepository(installed.provenance.repository)) {
    return { early: false, reason: "other-repository" };
  }
  if (release.provenance.workflow !== installed.provenance.workflow) return { early: false, reason: "other-workflow" };
  // As the build checks it, so the admin panel never offers what the build refuses.
  if (!sameRef(release.provenance.ref, installed.provenance.ref)) return { early: false, reason: "other-ref" };
  return { early: true, source: installed.provenance };
}
