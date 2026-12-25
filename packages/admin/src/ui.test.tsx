// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ActionMenu, Tabs } from "./ui.js";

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

  it("puts focus on its first action when it's opened from the keyboard, and not by a pointer", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const items = [
      { label: "Rename", onSelect: () => {}, disabled: true },
      { label: "Move", onSelect: () => {} },
      { label: "Delete", onSelect: () => {} },
    ];
    await act(async () => root.render(<ActionMenu label="More actions" items={items} />));
    const trigger = container.querySelector("button[aria-haspopup]") as HTMLButtonElement;
    const actions = () => [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    // `detail` counts the presses of a pointer's click, and is 0 for Enter's and Space's.
    const click = (detail: number) =>
      act(async () => void trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })));

    await click(0);
    expect(document.activeElement).toBe(actions()[1]);
    // One stop for Tab, which goes past the rest of them.
    expect(actions().map((action) => action.tabIndex)).toEqual([-1, -1, -1]);
    await click(0);
    await click(1);
    expect(document.activeElement).toBe(trigger);
    await click(1);

    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(actions()[1]);
    await act(async () => root.unmount());
  });
});

describe("Tabs", () => {
  it("is one stop for Tab, moves with the arrow keys, and names its panel by its tab", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    function Menus() {
      const [selected, setSelected] = useState("main");
      const tabs = [{ name: "main" }, { name: "old", disabled: true }, { name: "footer" }, { name: "social" }];
      return (
        <Tabs
          label="Menus"
          tabs={tabs.map((tab) => ({ ...tab, label: tab.name }))}
          selected={selected}
          onSelect={setSelected}
        >
          {selected}
        </Tabs>
      );
    }
    await act(async () => root.render(<Menus />));
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const panel = container.querySelector('[role="tabpanel"]');
    const press = async (key: string) => {
      await act(async () => {
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      });
      const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
      expect(tabs.map((tab) => tab.tabIndex)).toEqual(tabs.map((_, index) => (index === at ? 0 : -1)));
      expect(panel?.getAttribute("aria-labelledby")).toBe(tabs[at]?.id);
      return panel?.textContent;
    };
    expect(container.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe("Menus");
    tabs[0]?.focus();
    // The one that's off is stepped over, and past the last is the first.
    expect(await press("ArrowRight")).toBe("footer");
    expect(await press("ArrowRight")).toBe("social");
    expect(await press("ArrowRight")).toBe("main");
    expect(await press("ArrowLeft")).toBe("social");
    expect(await press("Home")).toBe("main");
    expect(await press("End")).toBe("social");
    await act(async () => root.unmount());
  });
});
