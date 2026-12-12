import { SetupError } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { createFailure, githubSetupFor, signInAddressProblem, signInFailure, tokenFormShown } from "./site-create-form";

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

describe("the setup page's token form", () => {
  it("shows once the sign-in address stops working, even where the form first drew without it", () => {
    const working = { canRedirect: true };
    expect(tokenFormShown(false, working)).toBe(false);
    expect(tokenFormShown(true, working)).toBe(true);
    // The owner edits the block's address to one that can't be used: no redirect button is drawn, so the token form
    // must be, whatever the form decided when it first drew.
    expect(tokenFormShown(false, githubSetupFor("h"))).toBe(true);
  });
});

describe("the setup page's problems", () => {
  it("says what to do about an unexpected error, and keeps the error's own words behind Details", () => {
    const created = createFailure(new TypeError("Failed to fetch"));
    expect(created.message).toMatch(/^Your site couldn't be created\./);
    expect(created.message).not.toContain("Failed to fetch");
    expect(created.details).toBe("Failed to fetch");
    const signedIn = signInFailure("offline");
    expect(signedIn.message).not.toContain("offline");
    expect(signedIn.details).toBe("offline");
  });

  it("keeps no details for an error the page explains", () => {
    const taken = createFailure(new SetupError("name-taken", "Repository creation failed."));
    expect(taken.message).toContain("Choose another name");
    expect(taken.details).toBeUndefined();
  });
});
