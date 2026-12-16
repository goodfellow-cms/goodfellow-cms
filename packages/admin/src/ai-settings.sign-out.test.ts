// @vitest-environment happy-dom
import { SignInError } from "@goodfellow-cms/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgettingAiKeys } from "./ai-settings.js";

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

  it("keeps them for other problems, and signs out even where they can't be removed", () => {
    kept();
    const signOut = vi.fn();
    forgettingAiKeys(signOut)(new SignInError("no-access", "No access."));
    expect(localStorage.getItem("goodfellow.ai.key.openai")).toBe("kept");
    expect(signOut).toHaveBeenCalledTimes(1);

    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("Storage is blocked");
    });
    forgettingAiKeys(signOut)(new SignInError("invalid", "Sign in again."));
    expect(signOut).toHaveBeenCalledTimes(2);
  });
});
