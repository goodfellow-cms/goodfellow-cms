import { planBroker } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { parseChoices, signInProblem } from "./site-setup-choices";

describe("the setup page's sign-in page domain", () => {
  it("is read as browsers write it, so what the page lets through, planBroker() takes", () => {
    const choices = parseChoices(
      "?purpose=group&git=github&signIn=broker&brokerHost=github-pages&brokerDomain=Signin.Example.org",
    );
    expect(choices?.brokerDomain).toBe("signin.example.org");
    expect(choices && signInProblem(choices)).toBeUndefined();
    const site = { package: "@goodfellow-cms/github", export: "github", options: { repo: "parish/site" } };
    expect(() =>
      planBroker({ release: new Map(), site, host: "github-pages", domain: choices?.brokerDomain }),
    ).not.toThrow();
  });

  it("refuses what planBroker() would refuse", () => {
    for (const domain of ["parish.github.io", "sign_in.example.org", "-a.example.org"]) {
      const choices = parseChoices(
        `?purpose=group&git=github&signIn=broker&brokerHost=github-pages&brokerDomain=${domain}`,
      );
      expect(choices && signInProblem(choices), domain).toBeTruthy();
    }
  });
});
