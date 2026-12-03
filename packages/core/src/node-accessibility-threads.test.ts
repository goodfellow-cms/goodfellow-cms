import { beforeEach, describe, expect, it, vi } from "vitest";

// Threads in place of Node's, which can fail to start, or end before answering, as each test chooses.
const threads = vi.hoisted(() => ({
  started: 0,
  stopped: 0,
  failAt: 0,
  exitEarly: false,
}));

vi.mock("node:worker_threads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:worker_threads")>();
  class Worker {
    private exit?: (code: number) => void;
    constructor() {
      threads.started++;
      if (threads.started === threads.failAt) throw new Error("No more threads.");
    }
    on(event: string, listener: (code: number) => void) {
      if (event === "exit") this.exit = listener;
      return this;
    }
    postMessage() {
      // Ends cleanly without answering, as a thread whose code returned early would.
      if (threads.exitEarly) setTimeout(() => this.exit?.(0));
    }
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
const pages = [page("/a"), page("/b"), page("/c")];

/** The checks' outcome, or `"hung"` where they haven't settled within a second. */
function settled(checks: Promise<unknown>): Promise<unknown> {
  return Promise.race([
    checks.then(
      () => "passed",
      (error: Error) => error.message,
    ),
    new Promise((resolve) => setTimeout(() => resolve("hung"), 1000)),
  ]);
}

describe("checkBuiltPagesKept on threads", () => {
  beforeEach(() => {
    Object.assign(threads, { started: 0, stopped: 0, failAt: 0, exitEarly: false });
  });

  it("stops the threads it started where another couldn't start, and says why it stopped", async () => {
    threads.failAt = 2;
    expect(await settled(checkBuiltPagesKept(pages, undefined, { threads: 3 }))).toBe("No more threads.");
    expect(threads.started).toBe(2);
    expect(threads.stopped).toBe(1);
  });

  it("fails, rather than waiting for good, where a thread ends before answering", async () => {
    threads.exitEarly = true;
    expect(await settled(checkBuiltPagesKept(pages, undefined, { threads: 3 }))).toMatch(/stopped with code 0/);
    expect(threads.stopped).toBe(3);
  });
});
