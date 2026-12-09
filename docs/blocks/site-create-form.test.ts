import { describe, expect, it } from "vitest";
import { githubSetupFor, signInAddressProblem } from "./site-create-form";

describe("the setup page's sign-in service address", () => {
  it("signs in with tokens, never failing to draw, where the address in the block's settings can't be used", () => {
    for (const address of ["h", "gitlab.example.org", "http://sign-in.example.org", "https://sign-in.example.org?x"]) {
      expect(() => githubSetupFor(address), address).not.toThrow();
      expect(githubSetupFor(address).canRedirect, address).toBe(false);
      expect(signInAddressProblem(address), address).toContain("https://");
    }
  });

  it("signs in through the sign-in service at an https address, and with tokens without one", () => {
    expect(signInAddressProblem("https://sign-in.example.org")).toBeUndefined();
    expect(() => githubSetupFor("https://sign-in.example.org")).not.toThrow();
    expect(signInAddressProblem("  ")).toBeUndefined();
  });
});
