// @vitest-environment happy-dom
import type { Menus } from "@goodfellow-cms/core";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { MenusEditor } from "./menus-editor.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: (() => void)[] = [];
afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
  document.body.innerHTML = "";
});

const START: Menus = {
  main: [
    { label: "Home", href: "/" },
    { label: "About", href: "/about", children: [{ label: "Staff", href: "/staff" }] },
    { label: "", href: "/contact" },
  ],
};

async function draw(start = START) {
  function Editor() {
    const [menus, setMenus] = useState(start);
    return <MenusEditor menus={menus} onChange={setMenus} />;
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Editor />));
  mounted.push(() => act(() => root.unmount()));
}

const focused = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName;

/** Presses the button with this name as the keyboard does, with focus on it. */
async function press(name: string) {
  const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  if (!button) throw new Error(`no button named ${name}`);
  await act(async () => button.focus());
  await act(async () => button.click());
}

describe("menus' tabs", () => {
  it("show where the first menu has no name", async () => {
    await draw({ "": [], main: [] });
    expect([...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(["", "main"]);
  });
});

describe("focus in a menu's links", () => {
  it("follows a link as it's moved, and goes to its other button at the end of the list", async () => {
    await draw();
    await press("Move Home down");
    expect(focused()).toBe("Move Home down");
    await press("Move Home down");
    // Home is last now, so its button that moves it down is off.
    expect(focused()).toBe("Move Home up");
  });

  it("goes to what's in a removed link's place, not the top of the page", async () => {
    await draw();
    // Staff's own row is the last under About, so what comes after it is About's button that adds another.
    await press("Remove Staff");
    expect(document.activeElement).not.toBe(document.body);
    await press("Remove About");
    // Without a label, the link is named by its address.
    expect(document.activeElement?.closest("[data-row]")?.getAttribute("data-row")).toBe("1");
    expect(document.querySelector('button[aria-label="Remove /contact"]')).not.toBeNull();
  });
});
