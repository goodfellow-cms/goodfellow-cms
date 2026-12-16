// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgettingAiKeys } from "./ai-settings.js";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("forgettingAiKeys", () => {
  it("forgets the AI keys kept in this browser before signing out, and passes on what it's given", () => {
    localStorage.setItem("goodfellow.ai.key.openai", "kept");
    sessionStorage.setItem("goodfellow.ai.key.custom", "kept for the tab");
    const signOut = vi.fn((reason: string) => {
      // The keys are gone by the time the sign-in ends.
      expect(localStorage.getItem("goodfellow.ai.key.openai")).toBeNull();
      expect(sessionStorage.getItem("goodfellow.ai.key.custom")).toBeNull();
      return `signed out: ${reason}`;
    });
    expect(forgettingAiKeys(signOut)("expired")).toBe("signed out: expired");
    expect(signOut).toHaveBeenCalledWith("expired");
  });
});
