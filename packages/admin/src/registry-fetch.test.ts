import { goodfellowRegistryUrl } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { REGISTRY_DIGESTS, registryFetchJson } from "./registry-fetch.js";
import { REGISTRY_VERSION } from "./registry-version.js";

describe("registryFetchJson", () => {
  it("takes none of Goodfellow's registry's files where the build embedded no digests", async () => {
    // Tests run the source, which no build has given digests to.
    expect(REGISTRY_DIGESTS).toBeUndefined();
    const url = goodfellowRegistryUrl(REGISTRY_VERSION).replace("{name}", "accordion");
    await expect(registryFetchJson(url)).rejects.toMatchObject({ problem: { code: "changed" } });
  });
});
