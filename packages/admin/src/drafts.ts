import { type DraftKeeper, type FileChange, type KeptDraft, memoryKeeper, SignInError } from "@goodfellow-cms/core";
import type { LoadState } from "./admin-context.js";

const DATABASE = "goodfellow-drafts";
const TABLE = "drafts";
const CURRENT_KEY = "goodfellow.draft";

function request<T>(pending: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    pending.onsuccess = () => resolve(pending.result);
    pending.onerror = () => reject(pending.error);
  });
}

/**
 * Keeps the draft of a site whose backend has no drafts of its own (a
 * full-stack site's server, a demo, the development servers) in the browser's
 * IndexedDB, which can hold uploads too large for local storage, so it stays
 * when the tab closes. `key` tells apart sites served from the same address.
 * Where the browser keeps nothing, such as in some private windows, it's kept
 * only while the page is open.
 */
export function browserDraftKeeper(key: string): DraftKeeper {
  if (typeof indexedDB === "undefined") return closedOnSignOut(memoryKeeper());
  let database: Promise<IDBDatabase> | undefined;
  const open = () => {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(DATABASE, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(TABLE);
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    return database;
  };
  const table = async (mode: IDBTransactionMode) => (await open()).transaction(TABLE, mode).objectStore(TABLE);
  return closedOnSignOut({
    load: async () => (await request((await table("readonly")).get(key))) as KeptDraft | undefined,
    save: async (draft) => {
      const store = await table("readwrite");
      if (draft) await request(store.put(draft, key));
      else await request(store.delete(key));
    },
  });
}

/** Counts sign-outs, so a keeper made before one keeps nothing after it. */
let signOuts = 0;
/** Saves under way, which signing out waits for before it empties the table. */
const saving = new Set<Promise<void>>();

/**
 * A keeper that keeps nothing once `forgetBrowserDrafts()` has started, so a save already on its way, such as one
 * waiting for the live site's files, can't put a draft back after signing out has emptied the table.
 */
export function closedOnSignOut(keeper: DraftKeeper): DraftKeeper {
  const made = signOuts;
  return {
    load: async () => (made === signOuts ? keeper.load() : undefined),
    save: async (draft) => {
      if (made !== signOuts) return;
      const saved = keeper.save(draft);
      saving.add(saved);
      try {
        await saved;
      } finally {
        saving.delete(saved);
      }
    },
  };
}

/** Empties the table `browserDraftKeeper()` keeps drafts in, for every site at this address. */
async function clearDraftTable(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(DATABASE, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(TABLE);
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  try {
    await request(database.transaction(TABLE, "readwrite").objectStore(TABLE).clear());
  } finally {
    database.close();
  }
}

/**
 * Forgets the drafts kept in this browser, and which draft it was working in, as signing out does, so the next
 * person to sign in on this computer, who may be someone with less access, doesn't find them. Drafts kept by the
 * site's host aren't touched: they're only no longer opened by themselves.
 */
export async function forgetBrowserDrafts(
  storage: Pick<Storage, "length" | "key" | "removeItem"> | undefined = localStorageOrNone(),
  clearTable: () => Promise<void> = clearDraftTable,
): Promise<void> {
  // Keepers made before now keep nothing more, and what they're saving now is saved before the table is emptied.
  signOuts++;
  await Promise.allSettled(saving);
  if (storage) {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key?.startsWith(`${CURRENT_KEY}:`)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  }
  await clearTable().catch(() => undefined);
}

function localStorageOrNone(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** The draft this browser was working in on a site, so it opens again when the admin panel does. */
export function rememberedDraft(site: string): string | undefined {
  try {
    return localStorage.getItem(`${CURRENT_KEY}:${site}`) ?? undefined;
  } catch {
    return undefined;
  }
}

export function rememberDraft(site: string, name: string | undefined): void {
  try {
    if (name) localStorage.setItem(`${CURRENT_KEY}:${site}`, name);
    else localStorage.removeItem(`${CURRENT_KEY}:${site}`);
  } catch {
    // Without storage, the draft is still listed, and can be opened again.
  }
}

/** When a draft started, from its name (`newDraftName()`), as the computer writes dates, or its name where that doesn't say. */
export function draftStarted(name: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})-/.exec(name);
  if (!match) return name;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return Number.isNaN(date.getTime())
    ? name
    : date.toLocaleDateString(undefined, { dateStyle: "long", timeZone: "UTC" });
}

/**
 * What **Publish all** starts from: the draft's changes and the live site as it is now, read together. A sign-in
 * that ran out, reading either (the live site's sources too, which `load()` gives as its error), goes to
 * `onSignInError`, for signing in again, as a publish that finds it does.
 */
export async function draftAndLive(
  changes: () => Promise<FileChange[]>,
  live: () => Promise<LoadState>,
  onSignInError?: (error: SignInError) => void,
): Promise<{ changes: FileChange[]; live: Extract<LoadState, { status: "ready" }> } | { error: unknown }> {
  // Both read to the end, so a sign-in that ran out reading one is found whatever the other did first.
  const [draft, current] = await Promise.allSettled([changes(), live()]);
  const loaded = current.status === "fulfilled" ? current.value : undefined;
  const errors: unknown[] = [
    ...(draft.status === "rejected" ? [draft.reason] : []),
    ...(current.status === "rejected" ? [current.reason] : []),
    ...(loaded && loaded.status !== "ready" ? [loaded.status === "error" ? loaded.error : false] : []),
  ];
  const signIn = errors.find(
    (error): error is SignInError => error instanceof SignInError && error.problem === "invalid",
  );
  if (signIn) onSignInError?.(signIn);
  if (draft.status === "rejected" || loaded?.status !== "ready") return { error: signIn ?? errors[0] };
  return { changes: draft.value, live: loaded };
}
