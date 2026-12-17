import { describe, expect, it } from "vitest";
import {
  isTaskRequestId,
  newTaskRequestId,
  openTaskAnswer,
  PluginTaskError,
  reservedTaskInputProblem,
  sealTaskAnswer,
  taskInputParts,
  taskKeys,
  taskRequestProblem,
  withTaskEditor,
} from "./plugin-tasks.js";

describe("tasks' answers", () => {
  it("are sealed to the request's key, and only that key opens them", async () => {
    const keys = await taskKeys();
    expect(JSON.parse(keys.publicKey)).not.toHaveProperty("d");
    const sealed = await sealTaskAnswer({ ok: true, output: { urls: ["https://bucket.example/a"] } }, keys.publicKey);
    expect(JSON.stringify(sealed)).not.toContain("bucket.example");
    expect(await openTaskAnswer(JSON.stringify(sealed), keys.privateKey)).toEqual({
      ok: true,
      output: { urls: ["https://bucket.example/a"] },
    });
    const other = await taskKeys();
    await expect(openTaskAnswer(JSON.stringify(sealed), other.privateKey)).rejects.toThrow(PluginTaskError);
  });

  it("say when the task couldn't run at all", async () => {
    const keys = await taskKeys();
    await expect(openTaskAnswer('{"version":1,"failed":true}', keys.privateKey)).rejects.toThrow(
      "The site's build service couldn't run the task.",
    );
    await expect(openTaskAnswer("not json", keys.privateKey)).rejects.toThrow(PluginTaskError);
  });
});

describe("tasks' requests", () => {
  it("are checked before anything runs them", async () => {
    const { publicKey } = await taskKeys();
    const id = newTaskRequestId();
    expect(isTaskRequestId(id)).toBe(true);
    const request = { id, plugin: "goodfellow-plugin-s3", task: "sign", input: "{}", key: publicKey };
    expect(taskRequestProblem(request)).toBeUndefined();
    expect(taskRequestProblem({ ...request, id: "../main" })).toBeDefined();
    expect(taskRequestProblem({ ...request, plugin: "x; rm -rf /" })).toBeDefined();
    expect(taskRequestProblem({ ...request, task: "Sign" })).toBeDefined();
    expect(taskRequestProblem({ ...request, input: "{" })).toBeDefined();
    expect(taskRequestProblem({ ...request, input: JSON.stringify("x".repeat(40_000)) })).toBeDefined();
    expect(
      taskRequestProblem({ ...request, key: JSON.stringify({ kty: "EC", crv: "P-256", d: "secret" }) }),
    ).toBeDefined();
    expect(taskRequestProblem({ ...request, plugin: "acme--goodfellow-plugin-s3" })).toBeUndefined();
  });
});

describe("tasks' inputs from a full-stack site's server", () => {
  const editor = { login: "alice", name: "Alice", role: "editor" as const, limits: { media: false } };

  it("reads who asked from an input the server wrapped", () => {
    expect(taskInputParts(withTaskEditor('{"a":1}', editor))).toEqual({ input: '{"a":1}', editor });
  });

  it("passes on the editor's input exactly as they sent it", () => {
    for (const sent of ["-0", "1e400", " [1, 2] ", `${"[".repeat(5000)}${"]".repeat(5000)}`]) {
      expect(taskInputParts(withTaskEditor(sent, editor))).toEqual({ input: sent, editor });
    }
    // An input the server didn't wrap as text is the editor's own.
    const unwrapped = JSON.stringify({ goodfellowServer: { editor, input: { a: 1 } } });
    expect(taskInputParts(unwrapped)).toEqual({ input: unwrapped });
  });

  it("reads no one from a wrapper whose details aren't as the server writes them", () => {
    for (const forged of [
      { login: "alice", role: "editor", limits: { pages: "/about" } },
      { login: "alice", role: "editor", name: 5 },
      { login: "alice", role: "editor", email: ["a@example.org"] },
      { login: "alice", role: "admin" },
      { login: "alice", role: "editor", extra: true },
    ]) {
      const input = JSON.stringify({ goodfellowServer: { editor: forged, input: 5 } });
      expect(taskInputParts(input), JSON.stringify(forged)).toEqual({ input });
    }
  });

  it("keeps the wrapper's name for Goodfellow, so a plugin's own input is never taken for one", () => {
    expect(reservedTaskInputProblem(JSON.stringify({ goodfellowServer: { input: 5 } }))).toMatch(/goodfellowServer/);
    expect(reservedTaskInputProblem(JSON.stringify({ goodfellowServer: 1, other: 2 }))).toBeUndefined();
    expect(reservedTaskInputProblem('"goodfellowServer"')).toBeUndefined();
  });
});
