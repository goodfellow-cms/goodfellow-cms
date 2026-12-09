import { describe, expect, it } from "vitest";
import { reviewOutcome } from "./plugins-screen.js";

describe("reviewOutcome", () => {
  it("says a review that couldn't read the code failed, rather than finding nothing", async () => {
    expect(await reviewOutcome(async () => [])).toBe("done");
    expect(await reviewOutcome(() => Promise.reject(new Error("jsDelivr can't be reached")))).toBe("failed");
  });
});
