import { DraftError, type KeptDraft, memoryKeeper, SignInError, type SiteContent } from "@goodfellow-cms/core";
import { describe, expect, it, vi } from "vitest";
import type { LoadState } from "./admin-context.js";
import {
  browserDraftKeeper,
  type ClearLock,
  closedOnSignOut,
  draftAndLive,
  draftKey,
  forgetBrowserDrafts,
  rememberDraft,
  rememberedDraft,
  restoreDraft,
} from "./drafts.js";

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
    // What's left is only the sign-out's own mark (`SIGN_OUT_KEY`), which names no draft.
    expect([...items.keys()]).toEqual(["goodfellow.ai", "goodfellow.drafts-sign-out"]);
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
    const lock = turns();
    await forgetBrowserDrafts(storage, clearTable, lock);
    // The next sign-in's keeper finds the table still holding the draft, and can't empty it either: it shows nothing,
    // and keeps nothing over it.
    const next = closedOnSignOut(inner, { storage, clearTable, lock });
    expect(await next.load()).toBeUndefined();
    await expect(next.save({ ...draft, name: "20261210-new" })).rejects.toBeInstanceOf(DraftError);
    expect(await inner.load()).toEqual(draft);
    // Once the table can be emptied, it is, the mark goes, and drafts are kept again.
    clearing = () => inner.save(undefined);
    expect(await next.load()).toBeUndefined();
    expect(items.has("goodfellow.drafts-uncleared")).toBe(false);
    await next.save(draft);
    expect(await next.load()).toEqual(draft);
  });

  it("waits for a save under way before emptying the table, and keeps nothing a keeper is asked to save afterwards", async () => {
    const inner = memoryKeeper();
    let finish = () => {};
    let started = () => {};
    const saveStarted = new Promise<void>((resolve) => (started = resolve));
    const slow = closedOnSignOut(
      {
        load: inner.load,
        save: (draft) => {
          started();
          return new Promise<void>((resolve) => (finish = () => void inner.save(draft).then(resolve)));
        },
      },
      { storage: noMarks() },
    );
    const draft: KeptDraft = { name: "20261209-abc", version: 1, base: "abc", changes: [], originals: {} };
    const saving = slow.save(draft);
    // Signing out only once the save is really in the keeper's hands.
    await saveStarted;
    let cleared = false;
    const forgetting = forgetBrowserDrafts(undefined, async () => {
      cleared = true;
      await inner.save(undefined);
    });
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
    // The table isn't emptied until the save that had started is done.
    expect(cleared).toBe(false);
    finish();
    await Promise.all([saving, forgetting]);
    expect(cleared).toBe(true);
    expect(await inner.load()).toBeUndefined();
    // A save that comes after signing out, such as one that was waiting for the live site's files, keeps nothing, and
    // says so, so the editor isn't told it was saved.
    await expect(slow.save(draft)).rejects.toBeInstanceOf(DraftError);
    expect(await inner.load()).toBeUndefined();
    expect(await slow.load()).toBeUndefined();
    // A keeper made after signing in again keeps drafts as before.
    const fresh = closedOnSignOut(inner, { storage: noMarks() });
    await fresh.save(draft);
    expect(await fresh.load()).toEqual(draft);
  });

  it("keeps nothing from a save asked for before signing out that hadn't reached the keeper yet", async () => {
    const inner = memoryKeeper();
    const save = vi.fn(inner.save);
    const keeper = closedOnSignOut({ load: inner.load, save }, { storage: noMarks() });
    const draft: KeptDraft = { name: "20261209-abc", version: 1, base: "abc", changes: [], originals: {} };
    const saving = keeper.save(draft);
    await forgetBrowserDrafts(undefined, async () => {});
    await expect(saving).rejects.toBeInstanceOf(DraftError);
    expect(save).not.toHaveBeenCalled();
    expect(await inner.load()).toBeUndefined();
  });

  it("doesn't empty the table once another tab has emptied it and kept a new draft", async () => {
    const items = new Map([["goodfellow.drafts-uncleared", "1"]]);
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
    const inner = memoryKeeper();
    const old: KeptDraft = { name: "20261208-old", version: 1, base: "abc", changes: [], originals: {} };
    const draft: KeptDraft = { name: "20261210-new", version: 1, base: "def", changes: [], originals: {} };
    await inner.save(old);
    const lock = turns();
    // Another tab is emptying the table for the sign-out that left the mark.
    let release = () => {};
    const otherTab = lock(() => new Promise<void>((resolve) => (release = resolve)));
    const clearTable = vi.fn(() => inner.save(undefined));
    const loading = closedOnSignOut(inner, { storage, clearTable, lock }).load();
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
    // It empties the table, takes the mark away, and keeps a new draft, before this tab's turn comes.
    await inner.save(undefined);
    storage.removeItem("goodfellow.drafts-uncleared");
    await inner.save(draft);
    release();
    await otherTab;
    expect(await loading).toEqual(draft);
    expect(clearTable).not.toHaveBeenCalled();
  });

  it("leaves the table to signing out where tabs can't take turns, showing and keeping nothing meanwhile", async () => {
    const items = new Map<string, string>([["goodfellow.drafts-uncleared", "1"]]);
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
    const old: KeptDraft = { name: "20261208-old", version: 1, base: "abc", changes: [], originals: {} };
    await inner.save(old);
    const noTurns: ClearLock = async () => false;
    const clearTable = vi.fn(() => inner.save(undefined));
    const keeper = closedOnSignOut(inner, { storage, clearTable, lock: noTurns });
    expect(await keeper.load()).toBeUndefined();
    await expect(keeper.save({ ...old, name: "20261210-new" })).rejects.toBeInstanceOf(DraftError);
    expect(clearTable).not.toHaveBeenCalled();
    expect(await inner.load()).toEqual(old);
    // Signing out empties it all the same.
    await forgetBrowserDrafts(storage, clearTable, noTurns);
    expect(clearTable).toHaveBeenCalledOnce();
    expect(items.has("goodfellow.drafts-uncleared")).toBe(false);
    expect(await inner.load()).toBeUndefined();
  });

  it("keeps nothing from a keeper another tab made before it signed out, even where its save was waiting its turn", async () => {
    const items = new Map<string, string>();
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
    const inner = memoryKeeper();
    const lock = turns();
    const keeper = closedOnSignOut(inner, { storage, clearTable: () => inner.save(undefined), lock });
    const draft: KeptDraft = { name: "20261209-abc", version: 1, base: "abc", changes: [], originals: {} };
    // Another tab signs out in its turn while this tab's save waits for it: it marks the sign-out, empties the
    // table, and takes its mark away, so the save finds no mark to act on.
    let release = () => {};
    const otherTab = lock(async () => {
      await new Promise<void>((resolve) => (release = resolve));
      storage.setItem("goodfellow.drafts-sign-out", "another");
      await inner.save(undefined);
    });
    const saving = keeper.save(draft);
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
    release();
    await otherTab;
    await expect(saving).rejects.toBeInstanceOf(DraftError);
    expect(await inner.load()).toBeUndefined();
    expect(await keeper.load()).toBeUndefined();
    // A save asked for afterwards keeps nothing either, while a keeper made since keeps drafts as before.
    await expect(keeper.save(draft)).rejects.toBeInstanceOf(DraftError);
    expect(await inner.load()).toBeUndefined();
    const fresh = closedOnSignOut(inner, { storage, clearTable: () => inner.save(undefined), lock });
    await fresh.save(draft);
    expect(await fresh.load()).toEqual(draft);
  });

  it("says where the table could be neither emptied nor marked", async () => {
    const items = new Map<string, string>();
    let full = false;
    const storage = {
      get length() {
        return items.size;
      },
      key: (index: number) => [...items.keys()][index] ?? null,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new DOMException("Full", "QuotaExceededError");
        items.set(key, value);
      },
      removeItem: (key: string) => void items.delete(key),
    };
    const blocked = () => Promise.reject(new Error("blocked"));
    expect(await forgetBrowserDrafts(storage, async () => {}, turns())).toBe(true);
    // Marked, though not emptied: keepers show nothing until they've emptied it.
    expect(await forgetBrowserDrafts(storage, blocked, turns())).toBe(true);
    items.clear();
    full = true;
    expect(await forgetBrowserDrafts(storage, blocked, turns())).toBe(false);
    expect(await forgetBrowserDrafts(undefined, blocked, turns())).toBe(false);
    // Marked, but other tabs couldn't be told of the sign-out, so a keeper one made before it could still keep.
    full = false;
    const told = {
      ...storage,
      setItem: (key: string, value: string) => {
        if (key === "goodfellow.drafts-sign-out") throw new DOMException("Full", "QuotaExceededError");
        storage.setItem(key, value);
      },
    };
    expect(await forgetBrowserDrafts(told, blocked, turns())).toBe(false);
    // Emptied, but where tabs can't take turns and couldn't be told either, a keeper another tab made just before may
    // read the table's record after it.
    const noTurns: ClearLock = async () => false;
    expect(await forgetBrowserDrafts(told, async () => {}, noTurns)).toBe(false);
    expect(await forgetBrowserDrafts(storage, async () => {}, noTurns)).toBe(true);
  });

  it("keeps the mark where the table's emptying is aborted after its request succeeded", async () => {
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
    const aborting = abortingIndexedDB();
    vi.stubGlobal("indexedDB", aborting.indexedDB);
    try {
      let done = false;
      const forgetting = forgetBrowserDrafts(storage, undefined, turns()).then(() => (done = true));
      await vi.waitFor(() => expect(aborting.cleared).toBe(true));
      // The clearing request has succeeded, but signing out waits for its transaction, which is then aborted.
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(done).toBe(false);
      aborting.abort();
      await forgetting;
    } finally {
      vi.unstubAllGlobals();
    }
    expect(items.get("goodfellow.drafts-uncleared")).toBe("1");
  });
});

describe("browserDraftKeeper", () => {
  const site = "https://site.example/";
  const draft: KeptDraft = { name: "20261209-abc", version: 1, base: "abc", changes: [], originals: {} };
  /** Local storage with no room left, so nothing written there tells other tabs anything. */
  const full = {
    length: 0,
    key: () => null,
    getItem: () => null,
    setItem: () => {
      throw new DOMException("Full", "QuotaExceededError");
    },
    removeItem: () => {},
  };

  it("keeps nothing from a keeper another tab made before it signed out, where local storage is full", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", full);
    try {
      const keeper = browserDraftKeeper(site);
      await keeper.save(draft);
      expect(database.rows.get(site)).toEqual(draft);
      // Another tab signs out as `forgetBrowserDrafts()` does there: it empties the table and records the sign-out.
      database.rows.clear();
      database.rows.set("\u0000signed-out", "another tab");
      await expect(keeper.save(draft)).rejects.toBeInstanceOf(DraftError);
      expect(database.rows.has(site)).toBe(false);
      expect(await keeper.load()).toBeUndefined();
      const fresh = browserDraftKeeper(site);
      await fresh.save(draft);
      expect(await fresh.load()).toEqual(draft);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("counts another tab's sign-out as after a keeper made before it, however long the table takes to open", async () => {
    let opened = () => {};
    const database = fakeIndexedDB(new Promise<void>((resolve) => (opened = resolve)));
    const locks = sharedLocks();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", full);
    vi.stubGlobal("navigator", { locks });
    try {
      database.rows.set(site, draft);
      const keeper = browserDraftKeeper(site);
      // Another tab signs out in its turn, asked for after the keeper was made, while the table hasn't opened yet.
      const otherTab = locks.request("goodfellow-drafts-clear", async () => {
        database.rows.clear();
        database.rows.set("\u0000signed-out", "another tab");
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      opened();
      await otherTab;
      await expect(keeper.save(draft)).rejects.toBeInstanceOf(DraftError);
      expect(database.rows.has(site)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("records each sign-out in the table it empties, and keeps the record where it's emptied for an earlier one", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      database.rows.set(site, draft);
      expect(await forgetBrowserDrafts(full, undefined, turns())).toBe(true);
      expect(database.rows.has(site)).toBe(false);
      const recorded = database.rows.get("\u0000signed-out");
      expect(recorded).toEqual(expect.any(String));
      // A draft left from a sign-out that couldn't empty the table, which a keeper made since empties again before it
      // keeps anything: the record stays as it was, so that keeper goes on keeping drafts.
      const old: KeptDraft = { ...draft, name: "20261208-old" };
      database.rows.set("https://other.example/", old);
      const marked = {
        getItem: (key: string) => (key === "goodfellow.drafts-uncleared" ? "1" : null),
        setItem() {},
        removeItem() {},
      };
      vi.stubGlobal("localStorage", marked);
      const keeper = browserDraftKeeper(site);
      await keeper.save(draft);
      expect(database.rows.has("https://other.example/")).toBe(false);
      expect(database.rows.get(site)).toEqual(draft);
      expect(database.rows.get("\u0000signed-out")).toBe(recorded);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("drafts kept for one person", () => {
  const site = "https://site.example/";
  const other = "https://site.example/other/";
  const draft: KeptDraft = { name: "20261209-abc", version: 1, base: "abc", changes: [], originals: {} };

  it("never opens a draft someone else kept on this computer, and forgets theirs as the next person's keeper is made", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      // The owner's draft, kept before their sign-in ran out (or before they signed out on the site itself), on this
      // site and another at the same address, one kept before drafts were kept for one person, and the editor's own.
      const owners: KeptDraft = { ...draft, name: "20261209-owner" };
      database.rows.set(draftKey(site, "owner"), owners);
      database.rows.set(draftKey(other, "owner"), owners);
      database.rows.set(site, { ...draft, name: "20261208-before" });
      database.rows.set(draftKey(other, "editor"), draft);
      database.rows.set("\u0000signed-out", "earlier");
      const keeper = browserDraftKeeper(draftKey(site, "editor"));
      expect(await keeper.load()).toBeUndefined();
      // The owner's draft on this site goes. Another site's are left for its own next sign-in, and the draft kept for
      // nobody stays unread.
      const signedIn = `\u0000signed-in ${site}`;
      expect([...database.rows.keys()].sort()).toEqual(
        ["\u0000signed-out", signedIn, site, draftKey(other, "owner"), draftKey(other, "editor")].sort(),
      );
      // The editor's own drafts go on being kept for them.
      await keeper.save(draft);
      expect(await keeper.load()).toEqual(draft);
      expect(database.rows.get(draftKey(site, "editor"))).toEqual(draft);
      // And the owner, signing in again on this computer later, finds nothing of the editor's.
      const ownersKeeper = browserDraftKeeper(draftKey(site, "owner"));
      expect(await ownersKeeper.load()).toBeUndefined();
      expect(database.rows.has(draftKey(site, "editor"))).toBe(false);
      expect(database.rows.get(signedIn)).toEqual({ person: "owner", turn: expect.any(String) });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("finds a person's own draft again once they sign in after their sign-in ran out", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      await browserDraftKeeper(draftKey(site, "owner")).save(draft);
      expect(await browserDraftKeeper(draftKey(site, "owner")).load()).toEqual(draft);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("forgets everyone else's drafts where tabs can't take turns", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", {});
    try {
      database.rows.set(draftKey(site, "owner"), draft);
      const keeper = browserDraftKeeper(draftKey(site, "editor"));
      expect(await keeper.load()).toBeUndefined();
      expect(database.rows.has(draftKey(site, "owner"))).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves what's kept alone where nobody signs in, as in a demo or on the development servers", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      database.rows.set(draftKey(other, "owner"), draft);
      const keeper = browserDraftKeeper(draftKey(site));
      await keeper.save(draft);
      expect(await keeper.load()).toEqual(draft);
      expect(database.rows.get(draftKey(other, "owner"))).toEqual(draft);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("opens again only the draft this person was working in, and forgets which drafts anyone else was in", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    try {
      rememberDraft(draftKey(site, "owner"), "20261209-owner");
      rememberDraft(draftKey(other, "owner"), "20261209-owner");
      rememberDraft(site, "20261208-before");
      rememberDraft(draftKey(other, "editor"), "20261209-editor");
      storage.setItem("goodfellow.ai", "{}");
      expect(rememberedDraft(draftKey(site, "editor"))).toBeUndefined();
      // Only the owner's on this site goes: another site's wait for its own next sign-in, and one remembered for nobody
      // isn't this person's to forget.
      expect(storage.keys().sort()).toEqual(
        [
          `goodfellow.draft:${draftKey(other, "owner")}`,
          `goodfellow.draft:${site}`,
          `goodfellow.draft:${draftKey(other, "editor")}`,
          "goodfellow.ai",
        ].sort(),
      );
      expect(rememberedDraft(draftKey(other, "editor"))).toBe("20261209-editor");
      expect(storage.getItem(`goodfellow.draft:${draftKey(other, "owner")}`)).toBeNull();
      expect(rememberedDraft(draftKey(site, "owner"))).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves other sites' drafts at the same address alone, sites with no sign-in included", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      // A developer's draft from one project's development server, and their own on another full-stack site, signed
      // in with another login.
      const local = "http://localhost:3000/";
      database.rows.set(local, draft);
      database.rows.set(draftKey(other, "alice.smith"), draft);
      rememberDraft(local, draft.name);
      const keeper = browserDraftKeeper(draftKey(local, "alice"));
      expect(await keeper.load()).toBeUndefined();
      expect(rememberedDraft(draftKey(local, "alice"))).toBeUndefined();
      expect(database.rows.get(local)).toEqual(draft);
      expect(database.rows.get(draftKey(other, "alice.smith"))).toEqual(draft);
      expect(rememberedDraft(local)).toBe(draft.name);
      expect(await browserDraftKeeper(local).load()).toEqual(draft);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("finds a person's draft whatever letter case their login comes in", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      expect(draftKey(site, "Alice@Example.org")).toBe(draftKey(site, "alice@example.org"));
      await browserDraftKeeper(draftKey(site, "Alice@Example.org")).save(draft);
      rememberDraft(draftKey(site, "Alice@Example.org"), draft.name);
      expect(await browserDraftKeeper(draftKey(site, "alice@example.org")).load()).toEqual(draft);
      expect(rememberedDraft(draftKey(site, "alice@example.org"))).toBe(draft.name);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps nothing from a tab still open for the person before, once someone else has signed in", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      const owners = browserDraftKeeper(draftKey(site, "owner"));
      await owners.save(draft);
      // The owner's sign-in ends with their tab still open, and the editor signs in in another.
      const editors = browserDraftKeeper(draftKey(site, "editor"));
      expect(await editors.load()).toBeUndefined();
      expect(database.rows.has(draftKey(site, "owner"))).toBe(false);
      await expect(owners.save({ ...draft, version: 2 })).rejects.toBeInstanceOf(DraftError);
      expect(database.rows.has(draftKey(site, "owner"))).toBe(false);
      expect(await owners.load()).toBeUndefined();
      // The editor's own go on being kept.
      await editors.save(draft);
      expect(await editors.load()).toEqual(draft);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps a stale keeper invalid after A → B → A sign-ins while reusing the generation for current keepers", async () => {
    const database = fakeIndexedDB();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      const stale = browserDraftKeeper(draftKey(site, "owner"));
      await stale.save(draft);
      // B signs in, then A signs in again.
      const otherKeeper = browserDraftKeeper(draftKey(site, "editor"));
      expect(await otherKeeper.load()).toBeUndefined();
      const fresh = browserDraftKeeper(draftKey(site, "owner"));
      const freshDraft = { ...draft, version: 2 };
      await fresh.save(freshDraft);
      // Another keeper created for A in the current sign-in reuses the same generation.
      const secondTab = browserDraftKeeper(draftKey(site, "owner"));
      expect(await secondTab.load()).toEqual(freshDraft);
      // The keeper made before B signed in stays invalid and cannot overwrite A's new draft.
      await expect(stale.save({ ...draft, version: 99 })).rejects.toBeInstanceOf(DraftError);
      expect(await stale.load()).toBeUndefined();
      expect(await fresh.load()).toEqual(freshDraft);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("preserves the sign-in record when retrying an unfinished clear from a failed sign-out", async () => {
    const database = fakeIndexedDB();
    const storage = memoryStorage();
    vi.stubGlobal("indexedDB", database.indexedDB);
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      // A failed sign-out left a stale draft in the table and marked it uncleared.
      database.rows.set(draftKey(site, "previous"), draft);
      storage.setItem("goodfellow.drafts-uncleared", "1");
      // A and B both create keepers before either loads; B records itself and invalidates A.
      const first = browserDraftKeeper(draftKey(site, "owner"));
      const second = browserDraftKeeper(draftKey(site, "editor"));
      // B's load retries the unfinished clear, deleting stale drafts while keeping B's sign-in record.
      expect(await second.load()).toBeUndefined();
      expect(database.rows.has(draftKey(site, "previous"))).toBe(false);
      expect(storage.getItem("goodfellow.drafts-uncleared")).toBeNull();
      // A's keeper stays invalidated and cannot write after the retry.
      await expect(first.save(draft)).rejects.toBeInstanceOf(DraftError);
      expect(database.rows.has(draftKey(site, "owner"))).toBe(false);
      // B's keeper still works normally.
      await second.save(draft);
      expect(await second.load()).toEqual(draft);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("retries sign-in recording when the initial sign-in transaction aborts on commit", async () => {
    const database = fakeIndexedDB();
    let abortNextWrite = true;
    const realOpen = database.indexedDB.open;
    const wrappedDB = {
      open: () => {
        const opening = realOpen();
        const origSuccess = () => {
          const db = opening.result;
          const origTx = db.transaction;
          db.transaction = ((_store: string, mode?: IDBTransactionMode) => {
            const tx = origTx();
            if (mode === "readwrite" && abortNextWrite) {
              abortNextWrite = false;
              const snapshot = new Map(database.rows);
              const origComplete = Object.getOwnPropertyDescriptor(tx, "oncomplete");
              Object.defineProperty(tx, "oncomplete", {
                configurable: true,
                set() {
                  // Simulate commit abort after all requests succeeded, rolling back writes.
                  const check = setInterval(() => {
                    if (
                      database.rows.size !== snapshot.size ||
                      [...database.rows.entries()].some(([k, v]) => snapshot.get(k) !== v)
                    ) {
                      clearInterval(check);
                      database.rows.clear();
                      for (const [k, v] of snapshot) database.rows.set(k, v);
                      tx.onabort?.();
                    }
                  }, 1);
                },
                get: origComplete?.get,
              });
            }
            return tx;
          }) as typeof db.transaction;
          handler?.();
        };
        let handler: (() => void) | undefined;
        Object.defineProperty(opening, "onsuccess", {
          configurable: true,
          set(fn) {
            handler = fn;
          },
          get() {
            return origSuccess;
          },
        });
        return opening;
      },
    };
    vi.stubGlobal("indexedDB", wrappedDB);
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", { locks: sharedLocks() });
    try {
      const keeper = browserDraftKeeper(draftKey(site, "owner"));
      // After the initial sign-in transaction aborted on commit, a subsequent save retries and succeeds.
      await keeper.save(draft);
      expect(await keeper.load()).toEqual(draft);
      expect(database.rows.get(`\u0000signed-in ${site}`)).toEqual({ person: "owner", turn: expect.any(String) });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps which draft it was where the list or the draft couldn't be read, as when the sign-in ran out", async () => {
    vi.stubGlobal("localStorage", memoryStorage());
    try {
      const key = draftKey(site, "owner");
      rememberDraft(key, "20261209-owner");
      const expired = new SignInError("invalid", "Sign in again.");
      const failing = { list: () => Promise.reject(expired), open: vi.fn() };
      expect(await restoreDraft(failing, key, () => false)).toEqual({ names: [], opened: undefined });
      expect(rememberedDraft(key)).toBe("20261209-owner");
      const unopened = { list: async () => ["20261209-owner"], open: () => Promise.reject(expired) };
      expect(await restoreDraft(unopened, key, () => false)).toEqual({ names: ["20261209-owner"], opened: undefined });
      expect(rememberedDraft(key)).toBe("20261209-owner");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("carries the draft a browser was in over to the person where drafts are the host's, on shared branches", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    try {
      // Remembered before drafts were remembered for one person.
      rememberDraft(site, "20261209-branch");
      const opened = { name: "20261209-branch" };
      const drafts = { list: async () => ["20261209-branch"], open: vi.fn(async () => opened as never) };
      const key = draftKey(site, "owner");
      expect(await restoreDraft(drafts, key, () => false, { shared: true })).toEqual({
        names: ["20261209-branch"],
        opened,
      });
      expect(rememberedDraft(key)).toBe("20261209-branch");
      expect(storage.getItem(`goodfellow.draft:${site}`)).toBeNull();
      // Where drafts are kept in this browser, nothing says whose it was, so it isn't carried over.
      rememberDraft(site, "20261208-kept");
      expect(rememberedDraft(draftKey(site, "editor"))).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("forgets nobody's draft where the person whose list was slow signed out before it came back", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    try {
      rememberDraft(draftKey(site, "editor"), "20261209-editor");
      let listed: (names: string[]) => void = () => {};
      const open = vi.fn();
      const drafts = { list: () => new Promise<string[]>((resolve) => (listed = resolve)), open };
      let cancelled = false;
      const restoring = restoreDraft(drafts, draftKey(site, "owner"), () => cancelled);
      cancelled = true;
      listed(["20261209-editor"]);
      expect(await restoring).toBeUndefined();
      expect(open).not.toHaveBeenCalled();
      expect(rememberedDraft(draftKey(site, "editor"))).toBe("20261209-editor");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("opens again the draft this person was working in, and forgets one that's gone", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    try {
      const key = draftKey(site, "owner");
      const opened = { name: "20261209-owner" };
      const drafts = { list: async () => ["20261209-owner"], open: vi.fn(async () => opened as never) };
      rememberDraft(key, "20261209-owner");
      expect(await restoreDraft(drafts, key, () => false)).toEqual({ names: ["20261209-owner"], opened });
      rememberDraft(key, "20261208-gone");
      expect(await restoreDraft(drafts, key, () => false)).toEqual({ names: ["20261209-owner"], opened: undefined });
      expect(rememberedDraft(key)).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/** Local storage kept in memory, as a browser's is. */
function memoryStorage() {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    keys: () => [...items.keys()],
  };
}

/**
 * IndexedDB as far as the keeper uses it: one table, whose requests change it as they're made and answer a moment
 * later, and whose transactions complete once their requests have answered.
 */
function fakeIndexedDB(firstOpen?: Promise<void>) {
  const rows = new Map<string, unknown>();
  let opens = 0;
  const transaction = () => {
    let pending = 0;
    const tx: { oncomplete?: () => void; onabort?: () => void; onerror?: () => void; objectStore: () => unknown } = {
      objectStore: () => store,
    };
    const answer = <T>(result: T) => {
      pending++;
      const asked: { result: T; onsuccess?: () => void; onerror?: () => void } = { result };
      setTimeout(() => {
        asked.onsuccess?.();
        pending--;
        setTimeout(() => {
          if (pending === 0) tx.oncomplete?.();
        });
      });
      return asked;
    };
    const store = {
      get: (key: string) => answer(rows.get(key)),
      getAllKeys: () => answer([...rows.keys()]),
      put: (value: unknown, key: string) => answer(void rows.set(key, value)),
      delete: (key: string) => answer(void rows.delete(key)),
      clear: () => answer(void rows.clear()),
    };
    return tx;
  };
  const database = { transaction, close: () => {} };
  return {
    rows,
    indexedDB: {
      open: () => {
        const opening: { result: typeof database; onsuccess?: () => void } = { result: database };
        // The first open waits for `firstOpen`, as a table that's slow to open does.
        const ready = opens++ === 0 && firstOpen ? firstOpen : Promise.resolve();
        ready.then(() => setTimeout(() => opening.onsuccess?.()));
        return opening;
      },
    },
  };
}

/** Web Locks as tabs share them: each request runs once those asked for before it have finished. */
function sharedLocks() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, run: () => Promise<void>) => {
      const next = last.then(run);
      last = next.catch(() => {});
      return next;
    },
  };
}

/** Storage with no mark in it, so a keeper never tries to empty the table. */
function noMarks() {
  return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
}

/** A lock as tabs share one: each run waits for the one before it to finish. */
function turns(): ClearLock {
  let last: Promise<void> = Promise.resolve();
  return (run) => {
    const next = last.then(run);
    last = next.catch(() => {});
    return next.then(() => true);
  };
}

/**
 * IndexedDB whose clearing and writing requests succeed, and whose transaction is then aborted when the test says
 * (`abort()`), so nothing is cleared.
 */
function abortingIndexedDB() {
  type Asked = { onsuccess?: () => void; onerror?: () => void };
  const state = { cleared: false };
  const answer = (then?: () => void) => {
    const asked: Asked = {};
    setTimeout(() => {
      asked.onsuccess?.();
      then?.();
    });
    return asked;
  };
  const transaction: {
    error: Error;
    oncomplete?: () => void;
    onabort?: () => void;
    onerror?: () => void;
    objectStore: () => { clear: () => Asked; put: () => Asked; get: () => Asked & { result?: unknown } };
  } = {
    error: new Error("aborted"),
    objectStore: () => ({
      clear: () => answer(() => (state.cleared = true)),
      put: () => answer(),
      get: () => answer(),
    }),
  };
  const database = { transaction: () => transaction, close: () => {} };
  return {
    get cleared() {
      return state.cleared;
    },
    abort: () => transaction.onabort?.(),
    indexedDB: {
      open: () => {
        const opening: { result: typeof database; onsuccess?: () => void } = { result: database };
        setTimeout(() => opening.onsuccess?.());
        return opening;
      },
    },
  };
}
