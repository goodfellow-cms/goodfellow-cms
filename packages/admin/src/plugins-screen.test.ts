import { describe, expect, it } from "vitest";
import { installedSource, reviewOutcome } from "./plugins-screen.js";

describe("reviewOutcome", () => {
  it("says a review that couldn't read the code failed, rather than finding nothing", async () => {
    expect(await reviewOutcome(async () => [])).toBe("done");
    expect(await reviewOutcome(() => Promise.reject(new Error("jsDelivr can't be reached")))).toBe("failed");
    // Reading the list of a package's files, or one of them, failed, so its code wasn't read.
    expect(await reviewOutcome(async () => [{}, { unread: "unavailable" }])).toBe("failed");
    // Packages the review's own limits left out are named in the confirmation, so the review still finished.
    expect(await reviewOutcome(async () => [{ unread: "too-many" }, { unread: "range" }])).toBe("done");
  });
});

describe("installedSource", () => {
  const source = { repository: "https://github.com/acme/guestbook", workflow: ".github/workflows/release.yml" };
  const read = async () => ({ ...source, ref: "refs/heads/main" });

  it("keeps a record that names its ref, and asks npm where the record names none", async () => {
    const recorded = { ...source, ref: "refs/heads/main" };
    expect(installedSource(recorded, () => Promise.reject(new Error("not asked")))).toBe(recorded);
    expect(await installedSource(undefined, read)).toEqual({ ...source, ref: "refs/heads/main" });
    // A record made before refs were kept would let a release from any branch look like it was built where this was.
    expect(await installedSource(source, read)).toEqual({ ...source, ref: "refs/heads/main" });
  });
});
