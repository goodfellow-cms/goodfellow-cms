import { beforeEach, describe, expect, it, vi } from "vitest";

// Threads in place of Node's, as each test chooses: the `failAt`th can't start; each ends cleanly once it has answered
// `exitAfter` pages; can't be sent a page once it has been sent `sendFailsAfter`; or answers with what can't be read.
const threads = vi.hoisted(() => ({
  started: 0,
  stopped: 0,
  failAt: 0,
  exitAfter: undefined as number | undefined,
  sendFailsAfter: undefined as number | undefined,
  garbled: false,
}));

vi.mock("node:worker_threads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:worker_threads")>();
  class Worker {
    private readonly listeners: Array<[string, (value: unknown) => void]> = [];
    private answered = 0;
    private sent = 0;
    constructor() {
      threads.started++;
      if (threads.started === threads.failAt) throw new Error("No more threads.");
    }
    on(event: string, listener: (value: unknown) => void) {
      this.listeners.push([event, listener]);
      return this;
    }
    postMessage({ id }: { id: number }) {
      // As Node's does with a page it can't copy to the thread.
      if (threads.sendFailsAfter !== undefined && this.sent >= threads.sendFailsAfter) {
        throw new Error("Couldn't send the page.");
      }
      this.sent++;
      if (threads.garbled) {
        setTimeout(() => this.emit("messageerror", new Error("Couldn't read the answer.")));
        return;
      }
      if (threads.exitAfter === undefined) return;
      // Answers its first pages, then ends cleanly without answering the next, as a thread whose code returned early
      // would.
      setTimeout(() => {
        if (this.answered < (threads.exitAfter ?? 0)) {
          this.answered++;
          this.emit("message", { id, problems: [] });
        } else this.emit("exit", 0);
      });
    }
    private emit(event: string, value: unknown) {
      for (const [name, listener] of this.listeners) if (name === event) listener(value);
    }
    async terminate() {
      threads.stopped++;
      // As Node's does, so the checks' own `exit` listener runs on every thread they stop, finished or not.
      this.emit("exit", 1);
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
async function settled(checks: Promise<unknown>): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      checks.then(
        () => "passed",
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      ),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve("hung"), 1000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

describe("checkBuiltPagesKept on threads", () => {
  beforeEach(() => {
    Object.assign(threads, {
      started: 0,
      stopped: 0,
      failAt: 0,
      exitAfter: undefined,
      sendFailsAfter: undefined,
      garbled: false,
    });
  });

  it("stops the threads it started where another couldn't start, and says why it stopped", async () => {
    threads.failAt = 2;
    expect(await settled(checkBuiltPagesKept(pages, undefined, { threads: 3 }))).toBe("No more threads.");
    expect(threads.started).toBe(2);
    expect(threads.stopped).toBe(1);
  });

  it("fails, rather than waiting for good, where a thread ends before answering", async () => {
    threads.exitAfter = 0;
    expect(await settled(checkBuiltPagesKept(pages, undefined, { threads: 3 }))).toMatch(/stopped with code 0/);
    expect(threads.stopped).toBe(3);
  });

  it("fails, too, where a thread ends partway, after answering a page", async () => {
    // Twice as many pages as threads, so each thread is sent another once it has answered its first.
    threads.exitAfter = 1;
    const more = [...pages, page("/d"), page("/e"), page("/f")];
    expect(await settled(checkBuiltPagesKept(more, undefined, { threads: 3 }))).toMatch(/stopped with code 0/);
    expect(threads.stopped).toBe(3);
  });

  it("fails, and stops the threads, where a later page can't be sent", async () => {
    // Each thread answers its first page, and can't be sent its second, from the listener its answer reached.
    threads.exitAfter = 99;
    threads.sendFailsAfter = 1;
    const more = [...pages, page("/d"), page("/e"), page("/f")];
    expect(await settled(checkBuiltPagesKept(more, undefined, { threads: 3 }))).toBe("Couldn't send the page.");
    expect(threads.stopped).toBe(3);
  });

  it("fails, rather than waiting for good, where a thread's answer can't be read", async () => {
    threads.garbled = true;
    expect(await settled(checkBuiltPagesKept(pages, undefined, { threads: 3 }))).toBe("Couldn't read the answer.");
    expect(threads.stopped).toBe(3);
  });

  it("checks every page on threads that answer them all", async () => {
    threads.exitAfter = 99;
    const more = [...pages, page("/d"), page("/e"), page("/f")];
    const checks = checkBuiltPagesKept(more, undefined, { threads: 3 });
    expect(await settled(checks)).toBe("passed");
    expect(await checks).toMatchObject({ checked: 6, kept: 0, threads: 3 });
    expect(threads.stopped).toBe(3);
  });
});
