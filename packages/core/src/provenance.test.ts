import { describe, expect, it } from "vitest";
import {
  type InstalledRelease,
  mayInstallEarly,
  normalizedRepository,
  provenanceAttestation,
  readProvenanceSource,
  sameRef,
  tagForm,
} from "./provenance.js";
import { fakePlugins } from "./themes-testing.js";

const source = {
  repository: "https://github.com/example/goodfellow-plugin-guestbook",
  workflow: ".github/workflows/release.yml",
};

describe("mayInstallEarly", () => {
  const installed: InstalledRelease = { release: "1.0.0", provenance: source };

  it("never lets a first install skip the wait", () => {
    expect(mayInstallEarly(undefined, { version: "1.0.1", provenance: source })).toEqual({
      early: false,
      reason: "not-installed",
    });
  });

  it("lets an update skip it only when both releases were built by the same repository and workflow", () => {
    expect(mayInstallEarly(installed, { version: "1.1.0", provenance: source })).toEqual({ early: true, source });
    // However the repository's address is spelled, and whatever the version says.
    expect(
      mayInstallEarly(installed, {
        version: "2.0.0",
        provenance: { ...source, repository: "git+https://github.com/Example/goodfellow-plugin-guestbook.git" },
      }),
    ).toEqual({ early: true, source });
  });

  it("says why it doesn't", () => {
    const reason = (release: Parameters<typeof mayInstallEarly>[1], before = installed) => {
      const decision = mayInstallEarly(before, release);
      return decision.early ? "early" : decision.reason;
    };
    expect(reason({ version: "1.0.1" })).toBe("no-provenance");
    expect(reason({ version: "1.0.1", provenance: source }, { release: "1.0.0" })).toBe("installed-no-provenance");
    expect(
      reason({ version: "1.0.1", provenance: { ...source, repository: "https://github.com/evil/guestbook" } }),
    ).toBe("other-repository");
    expect(reason({ version: "1.0.1", provenance: { ...source, workflow: ".github/workflows/other.yml" } })).toBe(
      "other-workflow",
    );
    // From another branch than the release installed, as the build checks.
    const main = { release: "1.0.0", provenance: { ...source, ref: "refs/heads/main" } };
    expect(reason({ version: "1.0.1", provenance: { ...source, ref: "refs/heads/other" } }, main)).toBe("other-ref");
    expect(reason({ version: "1.0.1", provenance: { ...source, ref: "refs/heads/main" } }, main)).toBe("early");
    const tagged = { release: "1.0.0", provenance: { ...source, ref: "refs/tags/v1.0.0" } };
    expect(reason({ version: "1.0.1", provenance: { ...source, ref: "refs/tags/x" } }, tagged)).toBe("other-ref");
    expect(reason({ version: "1.0.1", provenance: { ...source, ref: "refs/tags/v1.0.1" } }, tagged)).toBe("early");
    expect(reason({ version: "1.0.0", provenance: source })).toBe("not-newer");
    expect(reason({ version: "0.9.0", provenance: source })).toBe("not-newer");
  });

  it("reads a tag's form without its numbers or suffix, in one pass however long the tag", () => {
    expect(tagForm("refs/tags/v2.1.0")).toBe("refs/tags/vN.N.N");
    expect(tagForm("refs/tags/v2.1.0-beta.1")).toBe("refs/tags/vN.N.N");
    expect(tagForm("refs/tags/v2.1.0+build.5")).toBe("refs/tags/vN.N.N");
    expect(tagForm("refs/tags/v2.1.0-rc.1+build-5")).toBe("refs/tags/vN.N.N");
    expect(tagForm("refs/tags/release-v2.1.0")).toBe("refs/tags/release-vN.N.N");
    expect(tagForm("refs/tags/my-plugin-v1.2.3-rc.1")).toBe("refs/tags/my-plugin-vN.N.N");
    expect(tagForm("refs/tags/my-evil")).toBe("refs/tags/my-evil");
    expect(tagForm("refs/tags/pkg2-v1.0.0")).toBe("refs/tags/pkgN-vN.N.N");
    expect(tagForm("refs/tags/pkg2-v3")).toBe("refs/tags/pkgN-vN");
    expect(tagForm("refs/tags/v2")).toBe("refs/tags/vN");
    expect(sameRef("refs/tags/pkg2-evil", "refs/tags/pkg2-v1.0.0")).toBe(false);
    expect(sameRef("refs/tags/pkg2-evil", "refs/tags/pkg2-v3")).toBe(false);
    expect(sameRef("refs/tags/my-evil", "refs/tags/my-plugin-v1.2.3")).toBe(false);
    expect(sameRef("refs/tags/my-plugin-v1.3.0", "refs/tags/my-plugin-v1.2.3")).toBe(true);
    expect(tagForm("refs/heads/main")).toBe("refs/heads/main");
    const long = `refs/tags/+${"-".repeat(200_000)}!`;
    const started = Date.now();
    expect(tagForm(long)).toBe(long);
    const numbers = `refs/tags/v${"1.".repeat(100_000)}x`;
    expect(tagForm(numbers)).toBe(numbers.replace(/\d+/g, "N"));
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("provenance", () => {
  const npm = fakePlugins({
    plugins: [
      {
        name: "goodfellow-plugin-guestbook",
        releases: [
          { version: "1.0.0", provenance: true, repository: source.repository, files: {} },
          { version: "1.0.1", files: {} },
        ],
      },
    ],
  });

  it("reads where a release says it was built, and nothing for one without provenance", async () => {
    // With the ref it was built from, which the record keeps for updates installed early.
    expect(await readProvenanceSource("goodfellow-plugin-guestbook", "1.0.0", npm)).toEqual({
      ...source,
      ref: "refs/heads/main",
    });
    expect(await readProvenanceSource("goodfellow-plugin-guestbook", "1.0.1", npm)).toBeUndefined();
    expect(provenanceAttestation({ attestations: [{ predicateType: "other" }] })).toBeUndefined();
    expect(provenanceAttestation(null)).toBeUndefined();
  });

  it("spells repositories one way", () => {
    expect(normalizedRepository("git+https://github.com/Example/Site.git/")).toBe("https://github.com/example/site");
  });
});
