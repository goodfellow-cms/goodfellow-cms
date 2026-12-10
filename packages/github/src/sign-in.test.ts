import { describe, expect, it } from "vitest";
import { type IssuedToken, renewingToken, type SignInService, signInReturn } from "./sign-in.js";

describe("signInReturn", () => {
  it("reads the grant from after the # and keeps the screen", () => {
    expect(signInReturn("https://parish.example/admin/#/settings/editors?goodfellow_sign_in=abc&tab=1")).toEqual({
      grant: "abc",
      cleaned: "https://parish.example/admin/#/settings/editors?tab=1",
    });
  });

  it("reads a grant with no screen", () => {
    expect(signInReturn("https://parish.example/admin/#?goodfellow_sign_in=abc")).toEqual({
      grant: "abc",
      cleaned: "https://parish.example/admin/",
    });
  });

  it("reads a problem from after the #", () => {
    expect(signInReturn("https://parish.example/admin/#/pages?goodfellow_sign_in_error=not-installed")).toEqual({
      failed: "not-installed",
      cleaned: "https://parish.example/admin/#/pages",
    });
  });

  it("still reads an older worker's query", () => {
    expect(signInReturn("https://parish.example/admin/?goodfellow_sign_in=abc#/settings")).toEqual({
      grant: "abc",
      cleaned: "https://parish.example/admin/#/settings",
    });
  });

  it("leaves an address without a sign-in alone", () => {
    expect(signInReturn("https://parish.example/new-site/create/?host=github#/x?y=1")).toEqual({
      cleaned: "https://parish.example/new-site/create/?host=github#/x?y=1",
    });
  });
});

describe("renewingToken", () => {
  const issued = (token: string, expiresAt = new Date(Date.now() + 3_600_000).toISOString()): IssuedToken => ({
    token,
    expiresAt,
    session: `session-${token}`,
    user: { login: "maria", email: "1+maria@users.noreply.github.com" },
  });

  it("revokes a renewal still on its way when it stops, and never keeps or saves it", async () => {
    let land: (renewed: IssuedToken) => void = () => {};
    const service = {
      token: () =>
        new Promise<IssuedToken>((resolve) => {
          land = resolve;
        }),
    } as unknown as SignInService;
    const saved: string[] = [];
    const revoked: string[] = [];
    const source = renewingToken(service, issued("first"), (renewed) => saved.push(renewed.session));
    // A request renews the token, as one polling the build's status would, just before the person signs out.
    const renewing = source.token({ refresh: true });
    source.stop((tokens) => revoked.push(tokens.token));
    land(issued("second"));
    await expect(renewing).rejects.toMatchObject({ problem: "invalid" });
    await Promise.resolve();
    expect(revoked).toEqual(["first", "second"]);
    expect(saved).toEqual([]);
    expect(source.current().token).toBe("first");
    await expect(source.token()).rejects.toMatchObject({ problem: "invalid" });
  });
});
