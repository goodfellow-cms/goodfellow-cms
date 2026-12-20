import { PROVIDER_IDS, PROVIDERS, type ProviderId, type ProviderSettings } from "@goodfellow-cms/ai";
import { credentialStorage, type SignInError, type StorageLike } from "@goodfellow-cms/core";
import { useCallback, useEffect, useRef, useState } from "react";

const PREFERENCES_KEY = "goodfellow.ai";
const keyStorage = (provider: ProviderId) => credentialStorage(`goodfellow.ai.key.${provider}`);

/** What an editor chose, saved in their browser. Keys are saved separately, only where the editor chose. */
interface Preferences {
  provider?: ProviderId;
  models?: Partial<Record<ProviderId, string>>;
  baseUrl?: string;
  /** Whether the AI may find photos on Openverse; on unless turned off. */
  stockPhotos?: boolean;
}

function localStorageOrNull(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function loadPreferences(): Preferences {
  try {
    const saved = localStorageOrNull()?.getItem(PREFERENCES_KEY);
    return saved ? (JSON.parse(saved) as Preferences) : {};
  } catch {
    return {};
  }
}

function savePreferences(preferences: Preferences): void {
  try {
    localStorageOrNull()?.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // Storage can be full or blocked; the choice just won't be remembered.
  }
}

/** The open AI settings, told when the keys are forgotten so none keeps one to save again. */
const forgetting = new Set<() => void>();
/** How many times the keys have been forgotten, so settings opened before can tell theirs is gone. */
let forgotten = 0;

/** Removes every saved AI key from this browser, such as when the editor signs out, and from the settings open. */
export function forgetAiKeys(): void {
  forgotten += 1;
  for (const drop of forgetting) drop();
  for (const provider of PROVIDER_IDS) keyStorage(provider).clear();
}

/** Runs `listener` whenever saved AI keys are forgotten in this tab. */
export function onForgetAiKeys(listener: () => void): () => void {
  forgetting.add(listener);
  return () => {
    forgetting.delete(listener);
  };
}

/**
 * `onSignInError` that ends the sign-in with `signOut`, first forgetting every saved AI key so the next person on this
 * computer finds no key. A browser that won't let the keys be removed still signs out.
 */
export function forgettingAiKeys(signOut: (error: SignInError) => void): (error: SignInError) => void {
  return (error) => {
    try {
      forgetAiKeys();
    } catch {
      // Storage this browser won't reach keeps nothing that can be removed here.
    }
    signOut(error);
  };
}

/** The services a site offers, in the order they're listed, with Claude first by default. */
export function allowedProviders(ids: string[] | undefined): ProviderId[] {
  const allowed = PROVIDER_IDS.filter((id) => !ids || ids.includes(id));
  return allowed.length > 0 ? allowed : ["manual"];
}

export interface AiSettingsState extends ProviderSettings {
  remember: boolean;
}

/** The editor's AI service, model, and key, remembered between visits as they chose. */
export function useAiSettings(providers: ProviderId[]) {
  const [state, setState] = useState<AiSettingsState>(() => {
    const preferences = loadPreferences();
    const provider =
      preferences.provider && providers.includes(preferences.provider)
        ? preferences.provider
        : (providers[0] as ProviderId);
    const storage = keyStorage(provider);
    return {
      provider,
      model: preferences.models?.[provider] ?? PROVIDERS[provider].models?.[0] ?? "",
      apiKey: storage.load() ?? undefined,
      baseUrl: preferences.baseUrl,
      remember: storage.remembered(),
    };
  });

  // A key forgotten while these settings are open goes from them too, so changing Remember can't save it again; a key
  // typed afterwards, such as by whoever signs in next, is kept as usual.
  const opened = useRef(forgotten);
  useEffect(() => {
    const drop = () => setState((current) => ({ ...current, apiKey: undefined }));
    const unlisten = onForgetAiKeys(drop);
    // Keys forgotten between the first render and now went before these settings could hear of it.
    if (opened.current !== forgotten) drop();
    // Another tab forgetting remembered keys removes them from localStorage; drop any copy held here too.
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorageOrNull() || event.newValue !== null) return;
      if (event.key === null) {
        drop();
        return;
      }
      if (!event.key.startsWith("goodfellow.ai.key.")) return;
      const cleared = event.key.slice("goodfellow.ai.key.".length);
      setState((current) => (current.provider === cleared ? { ...current, apiKey: undefined } : current));
    };
    globalThis.addEventListener?.("storage", onStorage);
    return () => {
      unlisten();
      globalThis.removeEventListener?.("storage", onStorage);
    };
  }, []);

  const update = useCallback((asked: Partial<AiSettingsState>) => {
    const askedAt = forgotten;
    setState((was) => {
      // A change asked for before the keys were forgotten, and applied after, neither keeps the old key nor saves the
      // one it carried.
      const stale = askedAt !== forgotten;
      const current = stale ? { ...was, apiKey: undefined } : was;
      const changes: Partial<AiSettingsState> = stale ? { ...asked, apiKey: undefined } : asked;
      const switching = changes.provider !== undefined && changes.provider !== current.provider;
      const provider = changes.provider ?? current.provider;
      const preferences = loadPreferences();
      let next: AiSettingsState = { ...current, ...changes };

      if (switching) {
        const storage = keyStorage(provider);
        next = {
          ...next,
          apiKey: storage.load() ?? undefined,
          remember: storage.remembered(),
          model: changes.model ?? preferences.models?.[provider] ?? PROVIDERS[provider].models?.[0] ?? "",
        };
      } else if ("apiKey" in changes || "remember" in changes) {
        const storage = keyStorage(provider);
        if (next.apiKey) storage.save(next.apiKey, next.remember);
        else storage.clear();
      }

      savePreferences({
        ...preferences,
        provider,
        models: { ...preferences.models, [provider]: next.model },
        baseUrl: next.baseUrl,
      });
      return next;
    });
  }, []);

  return [state, update] as const;
}

/** Whether the editor lets the AI find openly licensed photos, remembered in this browser. On at first. */
export function useStockPhotoChoice() {
  const [on, setOn] = useState(() => loadPreferences().stockPhotos !== false);
  const update = useCallback((next: boolean) => {
    setOn(next);
    savePreferences({ ...loadPreferences(), stockPhotos: next });
  }, []);
  return [on, update] as const;
}
