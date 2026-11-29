import { type ContentStore, isEditablePath } from "@goodfellow-cms/core";
import { type RefObject, useEffect, useState, useSyncExternalStore } from "react";

/** How often the admin panel asks whether someone else has published, while its tab is shown. */
export const LATEST_CHECK_INTERVAL = 60_000;
/** Coming back to the tab asks at once, but never more often than this. */
const SOONEST_CHECK = 5000;

/** What someone else published after the site loaded. */
export interface NewerSite {
  /** The live site's revision now. */
  revision: string;
  /** The files that changed since the site loaded, where the store can say; otherwise unknown. */
  paths?: string[];
}

/**
 * What someone else has published since `loaded`, of the files the admin panel shows, or `undefined` where nothing
 * has changed or none of them has (a nightly update changing only the site's packages, say). The store's reads stay
 * at `loaded`: `latestRevision()` moves nothing.
 */
export async function newerSite(store: ContentStore, loaded: string): Promise<NewerSite | undefined> {
  if (!store.latestRevision) return undefined;
  const revision = await store.latestRevision();
  if (revision === loaded) return undefined;
  const changed = await store.changedPaths?.(loaded, revision).catch(() => undefined);
  if (!changed) return { revision };
  const paths = changed.filter(isEditablePath);
  return paths.length > 0 ? { revision, paths } : undefined;
}

/**
 * Whether the files `paths` names are among what `newer` changed: always where `newer` can't say which files
 * changed, since they may be.
 */
export function changesAny(newer: NewerSite | undefined, paths: readonly string[]): boolean {
  if (!newer) return false;
  return !newer.paths || newer.paths.some((path) => paths.includes(path));
}

/** What `watchNewerSite()` asks of, and tells, the page it's in. */
export interface NewerSiteWatch {
  /** Whether this editor is publishing, whose own commit would look like someone else's until the site has loaded it. */
  busy(): boolean;
  /** Whether the tab is shown; nothing is asked while it isn't. */
  shown(): boolean;
  /** What the latest check found. */
  found(newer: NewerSite | undefined): void;
}

/**
 * Asks `store` whether someone else has published since `loaded`, every `LATEST_CHECK_INTERVAL` while the tab is
 * shown, and `shown()` asks as the tab is shown again, at once or `SOONEST_CHECK` after the last check. Only the latest
 * check tells what it found, whichever finishes first, and each check waits for the next with the one timer.
 */
export function watchNewerSite(
  store: ContentStore,
  loaded: string,
  watch: NewerSiteWatch,
): { shown(): void; stop(): void } {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asked = Number.NEGATIVE_INFINITY;
  let checks = 0;
  const later = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void check(), delay);
  };
  const check = async () => {
    clearTimeout(timer);
    timer = undefined;
    if (stopped || !watch.shown()) return;
    asked = Date.now();
    const id = ++checks;
    later(LATEST_CHECK_INTERVAL);
    if (watch.busy()) return;
    const found = await newerSite(store, loaded).catch(() => undefined);
    // A publish that started meanwhile is this editor's own; a later check's answer is newer than this one's.
    if (!stopped && id === checks && !watch.busy()) watch.found(found);
  };
  later(LATEST_CHECK_INTERVAL);
  return {
    shown() {
      if (stopped || !watch.shown()) return;
      const wait = asked + SOONEST_CHECK - Date.now();
      if (wait <= 0) void check();
      // Just after a check: the next comes when it may, not a minute later.
      else later(wait);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

/**
 * What someone else has published since `loaded`, asked about while the tab is shown (`watchNewerSite()`), never
 * while `busy` counts a publish of this editor's own.
 */
export function useNewerSite(
  store: ContentStore,
  loaded: string | undefined,
  busy: RefObject<number>,
): NewerSite | undefined {
  const [newer, setNewer] = useState<{ loaded: string; newer: NewerSite }>();
  useEffect(() => {
    if (loaded === undefined || !store.latestRevision) return;
    const watcher = watchNewerSite(store, loaded, {
      busy: () => busy.current > 0,
      shown: () => document.visibilityState === "visible",
      found: (found) => setNewer(found && { loaded, newer: found }),
    });
    const onShown = () => watcher.shown();
    document.addEventListener("visibilitychange", onShown);
    window.addEventListener("focus", onShown);
    return () => {
      watcher.stop();
      document.removeEventListener("visibilitychange", onShown);
      window.removeEventListener("focus", onShown);
    };
  }, [store, loaded, busy]);
  // Once the site has loaded again, what was newer is what's shown.
  return newer && newer.loaded === loaded ? newer.newer : undefined;
}

// The editors open now, which say themselves when what they edit has changed, so the admin panel's banner doesn't.
let editorsOpen = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Says, while the calling editor is open, that it tells its editor about someone else's changes itself. */
export function useTellsOfNewer(): void {
  useEffect(() => {
    editorsOpen += 1;
    for (const listener of listeners) listener();
    return () => {
      editorsOpen -= 1;
      for (const listener of listeners) listener();
    };
  }, []);
}

/** Whether an editor that tells of someone else's changes itself is open. */
export function useEditorTellsOfNewer(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => editorsOpen > 0,
    () => false,
  );
}
