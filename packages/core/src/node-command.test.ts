import { describe, expect, it } from "vitest";
import { cmdArgument, commandToRun } from "./node-command.js";

const NODE = "C:\\Program Files\\nodejs\\node.exe";
const NPX = "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js";

describe("commandToRun", () => {
  it("runs npm and npx on Windows as their own scripts with this Node, so no shell reads an argument", () => {
    const place = { execPath: NODE, env: {}, exists: (path: string) => path === NPX };
    const args = ["--yes", "shadcn@3.1.0", "add", 'https://example.org/r?a=1&b=%PATH%"\r\necho hi'];
    expect(commandToRun("npx", args, "win32", place)).toEqual({ file: NODE, args: [NPX, ...args], shell: false });
    // npm's own, where npm started this.
    const own = "D:\\tools\\npm\\bin\\npm-cli.js";
    expect(
      commandToRun("npm", ["install"], "win32", { execPath: NODE, env: { npm_execpath: own }, exists: () => true }),
    ).toEqual({ file: NODE, args: [own, "install"], shell: false });
  });

  it("refuses, where npm's scripts can't be found, any argument cmd.exe would read as more than text", () => {
    const place = { execPath: NODE, env: {}, exists: () => false };
    expect(commandToRun("npx", ["--yes", "shadcn@3.1.0", "add", "https://example.org/r?a=1"], "win32", place)).toEqual({
      file: 'npx.cmd --yes shadcn@3.1.0 add "https://example.org/r?a=1"',
      args: [],
      shell: true,
    });
    for (const arg of ["a&b", "%PATH%", "line\nbreak", 'say "hi"', "a^b", "!x!"]) {
      expect(() => commandToRun("npx", ["add", arg], "win32", place), arg).toThrow();
    }
    // cmd.exe splits plain arguments at `=` and `,`, so those are quoted.
    expect(cmdArgument("a=b")).toBe('"a=b"');
    expect(cmdArgument("a,b")).toBe('"a,b"');
  });

  it("runs git without a shell, so a message with spaces stays one argument", () => {
    const message = ["commit", "--message", "Update the site's files for Goodfellow 0.7.0"];
    expect(commandToRun("git", message, "win32")).toEqual({ file: "git", args: message, shell: false });
    expect(commandToRun("npm", ["install"], "linux")).toEqual({ file: "npm", args: ["install"], shell: false });
  });
});
