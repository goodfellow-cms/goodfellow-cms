import { describe, expect, it, vi } from "vitest";

// Threads that start, and one that can't, in place of Node's, so starting part of the threads can be tried.
const threads = vi.hoisted(() => ({ started: 0, stopped: 0, failAt: 2 }));

vi.mock("node:worker_threads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:worker_threads")>();
  class Worker {
    constructor() {
      threads.started++;
      if (threads.started === threads.failAt) throw new Error("No more threads.");
    }
    on() {
      return this;
    }
    postMessage() {}
    async terminate() {
      threads.stopped++;
      // A thread that can't be stopped either, whose error mustn't hide the one that stopped the checks.
      throw new Error("Couldn't stop the thread.");
    }
  }
  return { ...actual, Worker };
});

// The worker script is there, as it is in core's build.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, existsSync: () => true };
});

const { checkBuiltPagesKept } = await import("./node-accessibility.js");

const page = (path: string) => ({
  path,
  file: `content/pages${path}.json`,
  html: `<!doctype html><html lang="en"><head><title>Parish</title></head><body><main class="gf-main"><h1>${path}</h1></main></body></html>`,
});

describe("checkBuiltPagesKept on threads", () => {
  it("stops the threads it started where another couldn't start", async () => {
    await expect(checkBuiltPagesKept([page("/a"), page("/b"), page("/c")], undefined, { threads: 3 })).rejects.toThrow(
      "No more threads.",
    );
    expect(threads.started).toBe(2);
    expect(threads.stopped).toBe(1);
  });
});
