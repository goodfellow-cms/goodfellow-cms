import { describe, expect, it } from "vitest";
import { embeddedDigests } from "./embedded-digests.js";

const digest = "7e68a3a69e1894076683253bb20e2b82b733c22b3e243fae723341836a2eec7b";

describe("embeddedDigests", () => {
  it("takes a build's digests", () => {
    expect(embeddedDigests({ accordion: digest })).toEqual({ accordion: digest });
  });

  it("gives none for anything that would let files through unchecked", () => {
    for (const value of [undefined, null, {}, [digest], "x", { accordion: "" }, { accordion: 1 }]) {
      expect(embeddedDigests(value)).toBeUndefined();
    }
  });
});
