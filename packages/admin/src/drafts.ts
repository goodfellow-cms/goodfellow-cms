import {
  type Draft,
  DraftError,
  type DraftKeeper,
  type FileChange,
  type KeptDraft,
  memoryKeeper,
  SignInError,
  type SiteDrafts,
} from "@goodfellow-cms/core";
import type { LoadState } from "./admin-context.js";

const DATABASE = "goodfellow-drafts";
const TABLE = "drafts";
const CURRENT_KEY = "goodfellow.draft";
/** Set while drafts kept before signing out may still be in the table, until it's been emptied. */
const UNCLEARED_KEY = "goodfellow.drafts-uncleared";
/**
 * Changed by every sign-out, in any tab, so a keeper another tab made before it keeps nothing after it: each keeper
 * remembers it as it's made, and checks it again in its turn, just before it reads or writes the table.
 */
const SIGN_OUT_KEY = "goodfellow.drafts-sign-out";
/**
 * The table's own record of the last sign-out, which signing out changes in the same transaction that empties the
 * table, so it holds where local storage can't be written, such as when it's full. Each keeper remembers it as it's
 * made, and writes only in a transaction that finds it unchanged, so no keeper made before a sign-out in any tab can
 * put a draft back after it. Its key is no site's, since sites' keys are addresses.
 */
const SIGNED_OUT = "\u0000signed-out";

/**
 * What the admin panel keeps a site's browser draft, and the draft it was working in, under: the site's address, and
 * who signed in (`person`, their `login`) where anyone did, so someone else signing in on the same computer, after a
 * sign-in ran out or a sign-out this browser never saw, never opens what another person kept. A space parts them,
 * since addresses never have one. Logins are compared in any letter case, as `limitsFor()` and the reviewers' list
 * compare them, so a person who signs in again as `Alice@example.org` rather than `alice@example.org` still finds
 * theirs. Backends with no sign-in, such as demos and the development servers, give no one.
 */
export function draftKey(site: string, person?: string): string {
  return person === undefined ? site : `${site} ${person.toLowerCase()}`;
}

/** The site's address in a key from `draftKey()`. */
function siteOf(key: string): string {
  const space = key.indexOf(" ");
  return space === -1 ? key : key.slice(0, space);
}

/** Who a key from `draftKey()` was kept for, or `undefined` for a site with no sign-in or a key from before keys had one. */
function personOf(key: string): string | undefined {
  const space = key.indexOf(" ");
  return space === -1 ? undefined : key.slice(space + 1);
}

/**
 * Whether what's kept under `kept` is the same site's as `key` but someone else's, which a keeper for `key` forgets as
 * it's made. Other sites served from the same address are left alone, since their next sign-in forgets them in turn,
 * and so is what's kept for nobody (a site with no sign-in, such as the development servers, or a key from before
 * keys had a person), which no keeper for a person ever reads.
 */
function someoneElses(kept: IDBValidKey, key: string): boolean {
  if (typeof kept !== "string" || kept.startsWith("\u0000") || siteOf(kept) !== siteOf(key)) return false;
  const person = personOf(kept);
  return person !== undefined && person !== personOf(key);
}

/**
 * The table's record of who last signed in on a site (the person in their key) and which sign-in generation (`turn`)
 * it is, which their keeper writes as it forgets everyone else's drafts there. A keeper made for someone else before
 * then, or made for the same person before someone else signed in between (A → B → A), keeps nothing after it. Its key
 * is no site's, as `SIGNED_OUT`'s isn't.
 */
function signedInKey(site: string): string {
  return `\u0000signed-in ${site}`;
}

interface SignedInRecord {
  person: string;
  turn: string;
}

function isSignedInRecord(value: unknown): value is SignedInRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SignedInRecord).person === "string" &&
    typeof (value as SignedInRecord).turn === "string"
  );
}

type MarkStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * Runs `run` while no other tab at this address runs anything under the same lock, and says it did, or runs nothing
 * and gives `false` where tabs can't take turns.
 */
export type ClearLock = (run: () => Promise<void>) => Promise<boolean>;

/** Where the table's emptying is tracked, how it's emptied, and how tabs take turns at it, which tests replace. */
export interface ClearOptions {
  storage?: MarkStorage;
  clearTable?: () => Promise<void>;
  lock?: ClearLock;
}

const CLEAR_LOCK = "goodfellow-drafts-clear";

/**
 * Tabs at this address take turns at emptying the table (the Web Locks API), so one that saw the mark can't empty the
 * table after another has emptied it, taken the mark away, and kept a new draft. Every browser that draws the admin
 * panel has it (its styles need `light-dark()`, which came later), so it's missing only at an `http://` address other
 * than this computer, which browsers don't count as secure. There, keepers don't empty the table for an earlier
 * sign-out at all, and show and keep nothing until a sign-out has emptied it, rather than risk emptying it after
 * another tab has kept a new draft in it.
 */
const webLock: ClearLock = async (run) => {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return false;
  await locks.request(CLEAR_LOCK, run);
  return true;
};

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
 * when the tab closes. `key` (`draftKey()`) tells apart sites served from the
 * same address, and who signed in. Where it names someone, the keeper forgets
 * every draft kept on the site for anyone else as it's made, and keepers made
 * for anyone else before it keep nothing more, so a draft doesn't wait
 * in this browser for the next person to sign in after the sign-in it was kept
 * under ran out, or after a sign-out this browser never saw (the site's own, or
 * one whose site gives no address to sign out at). Where the browser keeps
 * nothing, such as in some private windows, it's kept only while the page is
 * open.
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
  // Read in a turn the keeper asks for as it's made (`webLock`), since tabs are given their turns in the order they
  // asked: a sign-out that asked before it empties the table and records itself first, and one that asked after waits
  // for this read, however long the table takes to open, so it always counts as after it. Where tabs can't take turns
  // (only at an `http://` address other than this computer's), it's read straight away, and only local storage tells
  // a keeper made just before another tab's sign-out of it.
  const read = async () => request((await table("readonly")).get(SIGNED_OUT));
  // Everyone else's drafts on this site go in the same turn, before this keeper reads or writes anything, and the
  // site's record of who signed in (`signedInKey()`) becomes this person, so keepers made for anyone else before now
  // keep nothing more. It's done as well as the browser lets it: where it can't, they stay in the table, but under
  // keys no keeper of this person's ever reads. The trade-offs: two people signed in on one site in one browser at once
  // lose each other's drafts, and a draft kept before drafts were kept for one person (under the site's address alone)
  // is no longer opened, rather than given to whoever signs in first, since nothing says whose it was: it stays in the
  // table, unread, until someone signs out here, which empties it (`forgetBrowserDrafts()`). Where nobody signs in on
  // this computer after a sign-in ran out, the draft stays for its own person to sign in again and find, as kept
  // changes do (`kept-edits.ts`), rather than going when it's needed most.
  const person = personOf(key);
  const signedIn = signedInKey(siteOf(key));
  const forgetOthers = async (retry = false, expectedSignedOut?: unknown): Promise<string | undefined> => {
    if (person === undefined) return undefined;
    try {
      const transaction = (await open()).transaction(TABLE, "readwrite");
      const committed = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error("The sign-in record couldn't be saved."));
        transaction.onerror = () => reject(transaction.error);
      });
      committed.catch(() => {});
      const store = transaction.objectStore(TABLE);
      if (retry && (await request(store.get(SIGNED_OUT))) !== expectedSignedOut) return undefined;
      const [keys, existing] = await Promise.all([request(store.getAllKeys()), request(store.get(signedIn))]);
      if (
        retry &&
        existing !== undefined &&
        (isSignedInRecord(existing) ? existing.person !== person : existing !== person)
      ) {
        return undefined;
      }
      const same = isSignedInRecord(existing) && existing.person === person;
      const turn = same ? existing.turn : `${Date.now()}-${Math.random()}`;
      const writes: Promise<unknown>[] = keys
        .filter((kept) => someoneElses(kept, key))
        .map((kept) => request(store.delete(kept)));
      if (!same) writes.push(request(store.put({ person, turn } satisfies SignedInRecord, signedIn)));
      await Promise.all([...writes, committed]);
      return turn;
    } catch {
      return undefined;
    }
  };
  let capturedTurn: string | undefined;
  const ready = new Promise<unknown>((resolve, reject) => {
    const init = async () => {
      capturedTurn = await forgetOthers();
      return read();
    };
    webLock(async () => {
      await init().then(resolve, reject);
    }).then((tookTurn) => {
      if (!tookTurn) init().then(resolve, reject);
    }, reject);
  });
  ready.catch(() => {});
  /**
   * Whether no sign-out has come since the keeper was made, and nobody else has signed in on the site since, read in
   * the transaction that goes on to use the table. Comparing the captured sign-in generation (`capturedTurn`) keeps an
   * older keeper for A invalid even after A → B → A sign-ins, while keepers created for the current person reuse the
   * same generation.
   */
  const unchanged = async (store: IDBObjectStore, signedOut: unknown) => {
    if ((await request(store.get(SIGNED_OUT))) !== signedOut) return false;
    if (person === undefined) return true;
    const last = await request(store.get(signedIn));
    if (capturedTurn !== undefined) {
      return isSignedInRecord(last) && last.person === person && last.turn === capturedTurn;
    }
    return last === undefined || (isSignedInRecord(last) ? last.person === person : last === person);
  };
  return closedOnSignOut({
    load: async () => {
      const signedOut = await ready;
      if (person !== undefined && capturedTurn === undefined) capturedTurn = await forgetOthers(true, signedOut);
      const store = await table("readonly");
      return (await unchanged(store, signedOut))
        ? ((await request(store.get(key))) as KeptDraft | undefined)
        : undefined;
    },
    save: async (draft) => {
      const signedOut = await ready;
      if (person !== undefined && capturedTurn === undefined) capturedTurn = await forgetOthers(true, signedOut);
      const store = await table("readwrite");
      if (!(await unchanged(store, signedOut))) {
        if (draft) throw forgottenDraft();
        return;
      }
      if (draft) await request(store.put(draft, key));
      else await request(store.delete(key));
    },
  });
}

/**
 * What a keeper made before a sign-out, or before someone else signed in on its site, gives where it's asked to keep a
 * draft after it: an error, so the editor isn't told it was saved. Throwing a draft away (`save(undefined)`) isn't
 * refused, since nothing is kept either way.
 */
function forgottenDraft(): DraftError {
  return new DraftError(
    "not-found",
    "The drafts kept in this browser were forgotten when someone signed out, or someone else signed in.",
  );
}

/** Counts sign-outs, so a keeper made before one keeps nothing after it. */
let signOuts = 0;
/** Saves under way, which signing out waits for before it empties the table. */
const saving = new Set<Promise<void>>();

/**
 * A keeper that keeps nothing once `forgetBrowserDrafts()` has started, in this tab or another, so a save already on
 * its way, such as one waiting for the live site's files, can't put a draft back after signing out has emptied the
 * table. It reads and writes the table only in its turn (`inTurn()`), so no sign-out can start between its check and
 * its write.
 */
export function closedOnSignOut(keeper: DraftKeeper, options: ClearOptions = {}): DraftKeeper {
  const made = signOuts;
  const { storage = localStorageOrNone(), clearTable = clearDraftTable, lock = webLock } = options;
  const signedOutAs = storage ? readKey(storage, SIGN_OUT_KEY) : null;
  const current = () => made === signOuts && (!storage || readKey(storage, SIGN_OUT_KEY) === signedOutAs);
  const turn = (run: () => Promise<void>) => inTurn(storage, clearTable, lock, current, run);
  return {
    load: async () => {
      if (!current()) return undefined;
      let found: KeptDraft | undefined;
      // An earlier sign-out that couldn't empty the table: try again, and show none of what it kept until it can.
      const ran = await turn(async () => {
        found = await keeper.load();
      });
      return ran ? found : undefined;
    },
    save: async (draft) => {
      if (!current()) {
        if (draft) throw forgottenDraft();
        return;
      }
      // Under way from the start, so a sign-out meanwhile waits for it before emptying the table.
      const saved = (async () => {
        if (!(await turn(() => keeper.save(draft))) && draft) throw forgottenDraft();
      })();
      saving.add(saved);
      try {
        await saved;
      } finally {
        saving.delete(saved);
      }
    },
  };
}

/**
 * Runs `run` where the table holds nothing from before the last sign-out and no sign-out has come since the keeper
 * was made (`current`), emptying the table first where a sign-out couldn't, and says whether it ran. It all happens in
 * this tab's turn, since another tab may have emptied the table, kept a new draft, or signed out meanwhile. Where tabs
 * can't take turns, the table isn't emptied here, and nothing runs while it's marked.
 */
async function inTurn(
  storage: MarkStorage | undefined,
  clearTable: () => Promise<void>,
  lock: ClearLock,
  current: () => boolean,
  run: () => Promise<void>,
): Promise<boolean> {
  let ran = false;
  const tookTurn = await lock(async () => {
    if (storage && readMark(storage) !== null) {
      try {
        await clearTable();
      } catch {
        return;
      }
      try {
        storage.removeItem(UNCLEARED_KEY);
      } catch {}
    }
    if (!current()) return;
    await run();
    ran = true;
  });
  if (tookTurn) return ran;
  if ((storage && readMark(storage) !== null) || !current()) return false;
  await run();
  return true;
}

function readMark(storage: MarkStorage): string | null {
  return readKey(storage, UNCLEARED_KEY);
}

function readKey(storage: MarkStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Empties the table `browserDraftKeeper()` keeps drafts in, for every site at this address. Signing out (`signOut`)
 * records a new sign-out in the same transaction, which keepers made before it check before they write; emptying it
 * for an earlier sign-out keeps the record as it was, so keepers made since go on keeping.
 */
async function clearDraftTable(signOut = false): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(DATABASE, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(TABLE);
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  try {
    // Done once the transaction has committed, not when the request succeeds, which is before: the mark mustn't go
    // while a transaction that's then aborted could leave the drafts in the table.
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(TABLE, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("The drafts couldn't be cleared."));
      transaction.onerror = () => reject(transaction.error);
      const store = transaction.objectStore(TABLE);
      if (signOut) {
        store.clear();
        store.put(`${Date.now()}-${Math.random()}`, SIGNED_OUT);
        return;
      }
      // Keep metadata records (`\u0000`-prefixed: `SIGNED_OUT` and per-site `signedInKey()` records) so retrying an
      // unfinished clear deletes only drafts and preserves who signed in since.
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        for (const key of keys.result) {
          if (typeof key !== "string" || !key.startsWith("\u0000")) store.delete(key);
        }
      };
    });
  } finally {
    database.close();
  }
}

/**
 * Forgets the drafts kept in this browser, and which draft it was working in, as signing out does, so the next
 * person to sign in on this computer, who may be someone with less access, doesn't find them. Where the table can't
 * be emptied now, it stays marked, and keepers made later show and keep nothing until they've emptied it. Drafts kept
 * by the site's host aren't touched: they're only no longer opened by themselves. It gives `false` where the table
 * couldn't be emptied and either couldn't be marked or other tabs couldn't be told of the sign-out, or where tabs
 * can't take turns and couldn't be told, so whoever signs out can be told that what's kept here could still be found.
 */
export async function forgetBrowserDrafts(
  storage: (Pick<Storage, "length" | "key"> & MarkStorage) | undefined = localStorageOrNone(),
  clearTable: () => Promise<void> = () => clearDraftTable(true),
  lock: ClearLock = webLock,
): Promise<boolean> {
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
  // In this tab's turn, so another tab emptying the table for an earlier sign-out can't take this one's mark away
  // before this has emptied it. Where tabs can't take turns, signing out empties it all the same, and no keeper
  // empties it for an earlier sign-out.
  let forgotten = false;
  let told = false;
  const forget = async () => {
    // Keepers other tabs made before now keep nothing more, since each checks this in its turn before it writes. The
    // table's own record (`SIGNED_OUT`) does the same where this can't be written, once the table has been emptied.
    try {
      const signedOut = `${Date.now()}-${Math.random()}`;
      storage?.setItem(SIGN_OUT_KEY, signedOut);
      told = readKey(storage as MarkStorage, SIGN_OUT_KEY) === signedOut;
    } catch {}
    // Marked first, so a table this can't empty, or a tab closed while it does, still shows nothing it kept to
    // whoever signs in next: keepers empty it before they load anything (`inTurn()`).
    let marked = false;
    try {
      if (storage) {
        storage.setItem(UNCLEARED_KEY, "1");
        marked = readMark(storage) !== null;
      }
    } catch {}
    try {
      await clearTable();
    } catch {
      // Not emptied, so its record of sign-outs is as it was: only local storage tells other tabs' keepers.
      forgotten = marked && told;
      return;
    }
    forgotten = true;
    try {
      storage?.removeItem(UNCLEARED_KEY);
    } catch {}
  };
  if (!(await lock(forget))) {
    await forget();
    // Without turns, a keeper another tab made just before this may read the table's record only after it, so only
    // local storage tells it of the sign-out: where that couldn't be written, its drafts could come back.
    if (!told) forgotten = false;
  }
  return forgotten;
}

function localStorageOrNone(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The draft this browser was working in on a site, so it opens again when the admin panel does, under `key`
 * (`draftKey()`): only for the person who was working in it. Where `key` names someone, which drafts anyone else was
 * working in on the site is forgotten, as `browserDraftKeeper()` forgets their drafts. `shared` says the drafts are
 * the host's own, on branches every editor of the site sees: there the draft remembered before drafts were remembered
 * for one person (under the site's address alone) is carried over to this person rather than forgotten, since it only
 * names a branch they can open anyway.
 */
export function rememberedDraft(key: string, { shared = false }: { shared?: boolean } = {}): string | undefined {
  try {
    const person = personOf(key);
    if (person !== undefined) {
      const site = siteOf(key);
      const before = localStorage.getItem(`${CURRENT_KEY}:${site}`);
      if (shared && before) {
        if (localStorage.getItem(`${CURRENT_KEY}:${key}`) === null)
          localStorage.setItem(`${CURRENT_KEY}:${key}`, before);
        localStorage.removeItem(`${CURRENT_KEY}:${site}`);
      }
      const others: string[] = [];
      for (let index = 0; index < localStorage.length; index++) {
        const stored = localStorage.key(index);
        if (stored?.startsWith(`${CURRENT_KEY}:`) && someoneElses(stored.slice(CURRENT_KEY.length + 1), key)) {
          others.push(stored);
        }
      }
      for (const stored of others) localStorage.removeItem(stored);
    }
    return localStorage.getItem(`${CURRENT_KEY}:${key}`) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Opens again the draft this browser was working in on a site under `key` (`rememberedDraft()`, with `shared` as it
 * takes it), where it's still there, with the names of the site's drafts, or `undefined` where `cancelled` says the
 * admin panel has moved on, such as to someone else's sign-in. `cancelled` is asked as soon as the list comes back,
 * before `rememberedDraft()` forgets which drafts anyone else was working in, so a person who signed out while their
 * list was slow never forgets the draft of whoever signed in after them, and again once the draft has opened. Which
 * draft it was is forgotten only where the list came back without it: where listing or opening failed, as where the
 * sign-in ran out or the network did, it's kept, to open once the person has signed in again.
 */
export async function restoreDraft(
  drafts: Pick<SiteDrafts, "list" | "open">,
  key: string,
  cancelled: () => boolean,
  options: { shared?: boolean } = {},
): Promise<{ names: string[]; opened: Draft | undefined } | undefined> {
  let names: string[] = [];
  let listed = true;
  try {
    names = await drafts.list();
  } catch {
    listed = false;
  }
  if (cancelled()) return undefined;
  const remembered = rememberedDraft(key, options);
  let opened: Draft | undefined;
  let gone = listed;
  if (remembered && names.includes(remembered)) {
    try {
      opened = await drafts.open(remembered);
    } catch {
      gone = false;
    }
  }
  if (cancelled()) return undefined;
  if (!opened && gone) rememberDraft(key, undefined);
  return { names, opened };
}

export function rememberDraft(key: string, name: string | undefined): void {
  try {
    if (name) localStorage.setItem(`${CURRENT_KEY}:${key}`, name);
    else localStorage.removeItem(`${CURRENT_KEY}:${key}`);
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
