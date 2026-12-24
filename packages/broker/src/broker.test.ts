// @vitest-environment happy-dom
import {
  BROKER_CONNECT_MESSAGE,
  BROKER_READY_MESSAGE,
  type BrokerPort,
  type GitBackend,
  remoteBackend,
} from "@goodfellow-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startBroker } from "./broker.js";
import { ANSWER_DELAY_MS } from "./hold.js";

const ADMIN = "https://parish.example";

/** The broker's page showing the admin panel of a site whose backend has `methods`, and that backend as it reaches it. */
async function shown(methods: object): Promise<GitBackend> {
  const signedIn = {
    user: { login: "maria" },
    revision: async () => "a".repeat(40),
    read: async (path: string) => (path === "content/site.json" ? JSON.stringify({ url: `${ADMIN}/` }) : undefined),
    readAt: async () => undefined,
    signOut: () => {},
    ...methods,
  };
  const root = document.createElement("div");
  document.body.append(root);
  // The frame's window stands in for the admin panel's, which nothing loads here.
  const connected = new Promise<BrokerPort>((resolve) => {
    const panel = {
      postMessage: (message: { type?: string }, _origin: string, ports: BrokerPort[]) => {
        if (message.type === BROKER_CONNECT_MESSAGE && ports[0]) resolve(ports[0]);
      },
    };
    vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(panel as unknown as Window);
  });
  await startBroker({
    root,
    config: { sites: [{ package: "host", export: "host", options: { repo: "parish/site" } }] },
    hosts: { host: async () => ({ host: () => ({ name: "Host", restore: async () => signedIn }) }) },
  });
  const source = root.querySelector("iframe")?.contentWindow;
  window.dispatchEvent(
    new MessageEvent("message", { data: { type: BROKER_READY_MESSAGE }, origin: ADMIN, source: source ?? null }),
  );
  return remoteBackend(await connected);
}

const dialogs = () => [...document.querySelectorAll("dialog")];

/** Waits until one question shows, and no other, once `before` has been answered. */
const opened = (before?: HTMLDialogElement) =>
  vi.waitFor(() => {
    expect(dialogs()).toHaveLength(1);
    expect(dialogs()[0]).not.toBe(before);
  });

describe("the broker's questions", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    // Signing out stops it listening for the next test's admin panel.
    document.querySelector<HTMLButtonElement>(".broker-bar button:last-child")?.click();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.replaceChildren();
    sessionStorage.clear();
    localStorage.clear();
  });

  it("are shown one at a time, each with its own wait before it can be answered", async () => {
    const start = vi.fn(async () => {});
    const invite = vi.fn(async () => {});
    const backend = await shown({ updates: { start }, editors: { list: async () => ({ editors: [] }), invite } });
    // Two calls at once, both of which it asks about.
    const answers = Promise.allSettled([
      backend.updates?.start?.("latest"),
      backend.editors?.invite?.("sam", "editor"),
    ]);
    await opened();
    const allow = () => dialogs()[0]?.querySelector<HTMLButtonElement>("button.broker-primary");
    const [first] = dialogs();
    await vi.advanceTimersByTimeAsync(ANSWER_DELAY_MS);
    expect(allow()?.disabled).toBe(false);
    allow()?.click();
    // The next opens only now, with its buttons off however long ago it was asked.
    await opened(first);
    expect(allow()?.disabled).toBe(true);
    allow()?.click();
    expect(dialogs()).toHaveLength(1);
    expect(start.mock.calls.length + invite.mock.calls.length).toBeLessThan(2);
    await vi.advanceTimersByTimeAsync(ANSWER_DELAY_MS);
    allow()?.click();
    expect((await answers).map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);
    expect(start).toHaveBeenCalledTimes(1);
    expect(invite).toHaveBeenCalledTimes(1);
    expect(dialogs()).toHaveLength(0);
  });

  it("go on to the next once one is turned down", async () => {
    const start = vi.fn(async () => {});
    const backend = await shown({ updates: { start } });
    const answers = Promise.allSettled([backend.updates?.start?.("latest"), backend.updates?.start?.("latest")]);
    await opened();
    const [first] = dialogs();
    first?.querySelector("button")?.click();
    await opened(first);
    await vi.advanceTimersByTimeAsync(ANSWER_DELAY_MS);
    dialogs()[0]?.querySelector<HTMLButtonElement>("button.broker-primary")?.click();
    expect((await answers).map(({ status }) => status)).toEqual(["rejected", "fulfilled"]);
    expect(start).toHaveBeenCalledTimes(1);
  });
});
