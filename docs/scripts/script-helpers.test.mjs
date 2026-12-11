import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { commandToRun, servedPath } from "./script-helpers.mjs";

describe("commandToRun", () => {
  it("runs everything without a shell, but npm and npx on Windows, with their arguments quoted", () => {
    expect(commandToRun("npm", ["install", "--no-audit"], "linux")).toEqual({
      file: "npm",
      args: ["install", "--no-audit"],
      shell: false,
    });
    // Node's own path on Windows often has spaces, and is never read by a shell.
    const node = "C:\\Program Files\\nodejs\\node.exe";
    expect(commandToRun(node, ["bin/create-goodfellow.js", "C:\\Users\\A B\\demo"], "win32")).toEqual({
      file: node,
      args: ["bin/create-goodfellow.js", "C:\\Users\\A B\\demo"],
      shell: false,
    });
    expect(commandToRun("npx", ["goodfellow", "build", "--base", "/a b/&calc"], "win32")).toEqual({
      file: 'npx.cmd goodfellow build --base "/a b/&calc"',
      args: [],
      shell: true,
    });
  });

  it("refuses on Windows an argument cmd.exe would change inside its quotes", () => {
    for (const arg of ["/%PATH%/", "a!b!", "a\nb", "a\rb"]) {
      expect(() => commandToRun("npx", ["goodfellow", "build", "--base", arg], "win32"), arg).toThrow();
      expect(commandToRun("npx", ["goodfellow", "build", "--base", arg], "linux").args).toContain(arg);
    }
  });
});

describe("servedPath", () => {
  const root = resolve("/srv/site");
  it("serves files under the prefix from the folder", () => {
    expect(servedPath(root, "/docs", "/docs/guide/index.html")).toBe(join(root, "guide/index.html"));
    expect(servedPath(root, "/docs", "/docs/")).toBe(join(root, "/"));
    // A name that only starts with two dots is a file in the folder.
    expect(servedPath(root, "/docs", "/docs/..assets/style.css")).toBe(join(root, "..assets/style.css"));
  });

  it("serves nothing outside the folder, however the address is written", () => {
    for (const url of [
      "/other/file",
      "/docs/../site-private/secret.txt",
      "/docs/%2e%2e/site-private/secret.txt",
      "/docs/..%2fsite-private%2fsecret.txt",
      "/docs/%E0%A4%A",
      "/docs/a%00b",
    ]) {
      expect(servedPath(root, "/docs", url), url).toBeUndefined();
    }
  });
});
