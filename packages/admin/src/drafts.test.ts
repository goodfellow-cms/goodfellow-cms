import { type KeptDraft, memoryKeeper, SignInError, type SiteContent } from "@goodfellow-cms/core";
import { describe, expect, it, vi } from "vitest";
import type { LoadState } from "./admin-context.js";
import { closedOnSignOut, draftAndLive, forgetBrowserDrafts } from "./drafts.js";

const ready: LoadState = { status: "ready", content: {} as SiteContent, revision: "abc", media: [] };
const changes = async () => [{ path: "content/pages/about.json", content: "{}" }];

describe("draftAndLive", () => {
  it("gives the draft's changes and the live site", async () => {
    const onSignInError = vi.fn();
    expect(await draftAndLive(changes, async () => ready, onSignInError)).toEqual({
      changes: await changes(),
      live: ready,
    });
    expect(onSignInError).not.toHaveBeenCalled();
  });

  it("signs in again where reading the live site, its sources included, finds the sign-in ran out", async () => {
    const expired = new SignInError("invalid", "Sign in again.");
    const onSignInError = vi.fn();
    // As `load()` gives it: the error its reading threw, as its state.
    const read = await draftAndLive(changes, async () => ({ status: "error", error: expired }), onSignInError);
    expect(read).toEqual({ error: expired });
    expect(onSignInError).toHaveBeenCalledWith(expired);
  });

  it("signs in again where reading the draft finds the sign-in ran out", async () => {
    const expired = new SignInError("invalid", "Sign in again.");
    const onSignInError = vi.fn();
    const read = await draftAndLive(
      () => Promise.reject(expired),
      async () => ready,
      onSignInError,
    );
    expect(read).toEqual({ error: expired });
    expect(onSignInError).toHaveBeenCalledWith(expired);
  });

  it("signs in again where the live site finds the sign-in ran out after the draft failed otherwise", async () => {
    const expired = new SignInError("invalid", "Sign in again.");
    const onSignInError = vi.fn();
    // The draft's read fails first, with a problem of its own; the live site's then finds the sign-in ran out.
    const read = await draftAndLive(
      () => Promise.reject(new Error("The draft couldn't be read.")),
      () => new Promise((resolve) => setTimeout(() => resolve({ status: "error", error: expired }), 10)),
      onSignInError,
    );
    expect(read).toEqual({ error: expired });
    expect(onSignInError).toHaveBeenCalledWith(expired);
  });

  it("leaves other failures, and other sign-in problems, to the screen", async () => {
    const onSignInError = vi.fn();
    const failure = new Error("The site's server didn't answer.");
    expect(await draftAndLive(changes, async () => ({ status: "error", error: failure }), onSignInError)).toEqual({
      error: failure,
    });
    const other = new SignInError("not-owner", "Only owners can.");
    expect(
      await draftAndLive(
        () => Promise.reject(other),
        async () => ready,
        onSignInError,
      ),
    ).toEqual({ error: other });
    expect(await draftAndLive(changes, async () => ({ status: "loading" }), onSignInError)).toEqual({ error: false });
    expect(onSignInError).not.toHaveBeenCalled();
  });
});

describe("forgetBrowserDrafts", () => {
  it("forgets which draft each site was in, and empties the drafts kept in this browser", async () => {
    const items = new Map([
      ["goodfellow.draft:https://parish.example", "20261209-abc"],
      ["goodfellow.draft:https://other.example", "20261208-def"],
      ["goodfellow.ai", "{}"],
    ]);
    const storage = {
      get length() {
        return items.size;
      },
      key: (index: number) => [...items.keys()][index] ?? null,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
    const cleared = vi.fn(async () => {});
    await forgetBrowserDrafts(storage, cleared);
    expect([...items.keys()]).toEqual(["goodfellow.ai"]);
    expect(cleared).toHaveBeenCalledOnce();
  });

  it("shows nothing it kept to whoever signs in next where the table couldn't be emptied", async () => {
    const items = new Map<string, string>();
    const storage = {
      get length() {
        return items.size;
      },
      key: (index: number) => [...items.keys()][index] ?? null,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
    const inner = memoryKeeper();
    const draft: KeptDraft = { name: "20261209-abc", version: 1, base: "abc", changes: [], originals: {} };
    await inner.save(draft);
    let clearing: () => Promise<void> = () => Promise.reject(new Error("blocked"));
    const clearTable = () => clearing();
    await forgetBrowserDrafts(storage, clearTable);
    // The next sign-in's keeper finds the table still holding the draft, and can't empty it either: it shows nothing,
    // and keeps nothing over it.
    const next = closedOnSignOut(inner, { storage, clearTable });
    expect(await next.load()).toBeUndefined();
    await next.save({ ...draft, name: "20261210-new" });
    expect(await inner.load()).toEqual(draft);
    // Once the table can be emptied, it is, the mark goes, and drafts are kept again.
    clearing = () => inner.save(undefined);
    expect(await next.load()).toBeUndefined();
    expect(items.size).toBe(0);
    await next.save(draft);
    expect(await next.load()).toEqual(draft);
  });

  it("waits for a save under way, and keeps nothing a keeper made before it is asked to save afterwards", async () => {
    const inner = memoryKeeper();
    let finish = () => {};
    const slow = closedOnSignOut({
      load: inner.load,
      save: (draft) => new Promise<void>((resolve) => (finish = () => void inner.save(draft).then(resolve))),
    });
    const draft: KeptDraft = { name: "20261209-abc", version: 1, base: "abc", changes: [], originals: {} };
    const saving = slow.save(draft);
    let cleared = false;
    const forgetting = forgetBrowserDrafts(undefined, async () => {
      cleared = true;
      await inner.save(undefined);
    });
    await Promise.resolve();
    // The table isn't emptied until the save that had started is done.
    expect(cleared).toBe(false);
    finish();
    await Promise.all([saving, forgetting]);
    expect(cleared).toBe(true);
    expect(await inner.load()).toBeUndefined();
    // A save that comes after signing out, such as one that was waiting for the live site's files, keeps nothing.
    await slow.save(draft);
    expect(await inner.load()).toBeUndefined();
    expect(await slow.load()).toBeUndefined();
    // A keeper made after signing in again keeps drafts as before.
    const fresh = closedOnSignOut(inner);
    await fresh.save(draft);
    expect(await fresh.load()).toEqual(draft);
  });
});
