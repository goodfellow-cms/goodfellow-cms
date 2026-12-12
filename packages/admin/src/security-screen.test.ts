import { describe, expect, it, vi } from "vitest";
import { publishBrokerAddress } from "./security-screen.js";

const CONFIG =
  'import { defineConfig } from "@goodfellow-cms/core";\n\nexport default defineConfig({\n  blocks: {},\n});\n';
const broker = { url: "https://broker.example" };

describe("publishBrokerAddress", () => {
  it("forgets the sign-in and AI keys kept here once a broker's address is published", async () => {
    const forgetKept = vi.fn();
    const publish = vi.fn(async () => {
      expect(forgetKept).not.toHaveBeenCalled();
      return { ok: true as const };
    });
    const next = await publishBrokerAddress(CONFIG, broker, "Add the broker", publish, forgetKept);
    expect(next).toContain("broker.example");
    expect(publish).toHaveBeenCalledOnce();
    expect(forgetKept).toHaveBeenCalledOnce();
  });

  it("forgets nothing where publishing fails, or where the broker is taken away", async () => {
    const forgetKept = vi.fn();
    const failed = new Error("Someone else changed this");
    await expect(
      publishBrokerAddress(CONFIG, broker, "Add the broker", async () => ({ ok: false, error: failed }), forgetKept),
    ).rejects.toBe(failed);
    const withBroker = await publishBrokerAddress(CONFIG, broker, "Add", async () => ({ ok: true }));
    await publishBrokerAddress(withBroker, undefined, "Remove the broker", async () => ({ ok: true }), forgetKept);
    expect(forgetKept).not.toHaveBeenCalled();
  });
});
