// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ActionMenu } from "./ui.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ActionMenu", () => {
  it("closes on Escape after a click that didn't focus its button, as Safari's don't", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<ActionMenu label="More actions" items={[{ label: "Delete", onSelect: () => {} }]} />);
    });
    const trigger = container.querySelector<HTMLButtonElement>("button[aria-haspopup]");
    // A click dispatched by script moves no focus, which is what Safari does for a button.
    await act(async () => {
      trigger?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[role="menu"]')).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await act(async () => root.unmount());
  });

  it("gives focus back to its button before an action opens a dialog", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    // A dialog remembers what has focus as it opens, and gives focus back to it once it closes.
    let focusedAtSelect: Element | null = null;
    const onSelect = () => {
      focusedAtSelect = document.activeElement;
    };
    await act(async () => {
      root.render(<ActionMenu label="More actions" items={[{ label: "Schedule", onSelect }]} />);
    });
    const trigger = container.querySelector<HTMLButtonElement>("button[aria-haspopup]");
    await act(async () => {
      trigger?.click();
    });
    const item = container.querySelector<HTMLButtonElement>('[role="menuitem"]');
    item?.focus();
    expect(document.activeElement).toBe(item);

    await act(async () => {
      item?.click();
    });
    expect(focusedAtSelect).toBe(trigger);
    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await act(async () => root.unmount());
  });
});
