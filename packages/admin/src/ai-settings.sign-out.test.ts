// @vitest-environment happy-dom
import { SignInError } from "@goodfellow-cms/core";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgettingAiKeys, useAiSettings } from "./ai-settings.js";

// React's act() checks this, as a test framework that renders components sets it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

const kept = () => {
  localStorage.setItem("goodfellow.ai.key.openai", "kept");
  sessionStorage.setItem("goodfellow.ai.key.custom", "kept for the tab");
};

describe("forgettingAiKeys", () => {
  it("forgets the AI keys kept in this browser before a sign-in that's no longer accepted ends", () => {
    kept();
    const signOut = vi.fn(() => {
      // The keys are gone by the time the sign-in ends.
      expect(localStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
      expect(sessionStorage.getItem("goodfellow.ai.key.custom")).toBeNull();
    });
    const error = new SignInError("invalid", "Sign in again.");
    forgettingAiKeys(signOut)(error);
    expect(signOut).toHaveBeenCalledWith(error);
  });

  it("forgets them on every error that signs out, and signs out even where they can't be removed", () => {
    kept();
    const signOut = vi.fn();
    forgettingAiKeys(signOut)(new SignInError("unavailable", "Unavailable."));
    expect(localStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
    expect(sessionStorage.getItem("goodfellow.ai.key.custom")).toBeNull();
    expect(signOut).toHaveBeenCalledTimes(1);

    kept();
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("Storage is blocked");
    });
    forgettingAiKeys(signOut)(new SignInError("invalid", "Sign in again."));
    expect(signOut).toHaveBeenCalledTimes(2);
  });
});

describe("AI settings open as a sign-in ends", () => {
  it("can't save the forgotten key again, but keep a key typed afterwards", async () => {
    localStorage.setItem("goodfellow.ai.key.openai", "kept");
    let settings: ReturnType<typeof useAiSettings> | undefined;
    function Settings() {
      settings = useAiSettings(["openai"]);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Settings)));
    expect(settings?.[0].apiKey).toBe("kept");
    const invalid = new SignInError("invalid", "Sign in again.");

    // Changing Remember after the keys are forgotten, and in the same moment as they are.
    await act(async () => forgettingAiKeys(() => {})(invalid));
    await act(async () => settings?.[1]({ remember: true }));
    expect(localStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
    expect(settings?.[0].apiKey).toBeUndefined();
    await act(async () => settings?.[1]({ apiKey: "typed", remember: true }));
    await act(async () => {
      settings?.[1]({ remember: false });
      forgettingAiKeys(() => {})(invalid);
      settings?.[1]({ remember: true });
    });
    expect(localStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
    expect(sessionStorage.getItem("goodfellow.ai.key.openai")).toBeNull();

    // A key asked for before the keys are forgotten, but applied after, isn't saved either way.
    for (const remember of [true, false]) {
      await act(async () => {
        settings?.[1]({ apiKey: "queued", remember });
        forgettingAiKeys(() => {})(invalid);
      });
      expect(localStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
      expect(sessionStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
      expect(settings?.[0].apiKey).toBeUndefined();
    }

    // Whoever signs in next can still type one.
    await act(async () => settings?.[1]({ apiKey: "next", remember: true }));
    expect(localStorage.getItem("goodfellow.ai.key.openai")).toBe("next");
    await act(async () => root.unmount());
  });

  it("drops a remembered key when another tab removes it from localStorage", async () => {
    localStorage.setItem("goodfellow.ai.key.openai", "kept");
    let settings: ReturnType<typeof useAiSettings> | undefined;
    function Settings() {
      settings = useAiSettings(["openai"]);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Settings)));
    expect(settings?.[0].apiKey).toBe("kept");

    localStorage.removeItem("goodfellow.ai.key.openai");
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "goodfellow.ai.key.openai",
          oldValue: "kept",
          newValue: null,
          storageArea: localStorage,
        }),
      );
    });
    expect(settings?.[0].apiKey).toBeUndefined();
    await act(async () => settings?.[1]({ remember: false }));
    expect(localStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
    expect(sessionStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
    await act(async () => root.unmount());
  });
});
