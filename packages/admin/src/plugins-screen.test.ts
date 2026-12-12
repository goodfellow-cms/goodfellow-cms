import { describe, expect, it } from "vitest";
import { reviewOutcome } from "./plugins-screen.js";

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
