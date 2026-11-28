import { type ContentStore, isEditablePath } from "@goodfellow-cms/core";
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";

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

/**
 * Asks `store` whether someone else has published since `loaded`, about once a minute while the tab is shown, and as
 * soon as it's shown again. Never while `busy` says this editor is publishing, whose own commit would look like
 * someone else's until the site has loaded it.
 */
export function useNewerSite(
  store: ContentStore,
  loaded: string | undefined,
  busy: RefObject<number>,
): NewerSite | undefined {
  const [newer, setNewer] = useState<{ loaded: string; newer: NewerSite }>();
  const asked = useRef(0);
  useEffect(() => {
    if (loaded === undefined || !store.latestRevision) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      clearTimeout(timer);
      timer = undefined;
      if (document.visibilityState !== "visible") return;
      asked.current = Date.now();
      if (busy.current === 0) {
        const found = await newerSite(store, loaded).catch(() => undefined);
        // A publish that started meanwhile is this editor's own.
        if (!cancelled && busy.current === 0) setNewer(found && { loaded, newer: found });
      }
      if (!cancelled) timer = setTimeout(() => void check(), LATEST_CHECK_INTERVAL);
    };
    const onShown = () => {
      if (document.visibilityState === "visible" && Date.now() - asked.current >= SOONEST_CHECK) void check();
    };
    timer = setTimeout(() => void check(), LATEST_CHECK_INTERVAL);
    document.addEventListener("visibilitychange", onShown);
    window.addEventListener("focus", onShown);
    return () => {
      cancelled = true;
      clearTimeout(timer);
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
