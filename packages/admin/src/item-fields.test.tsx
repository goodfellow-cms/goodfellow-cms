// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImagesField } from "./item-fields.js";

vi.mock("./media-library.js", () => ({
  MediaChooser: () => <button type="button" aria-label="Choose" />,
  MediaThumb: () => null,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: (() => void)[] = [];
afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
  document.body.innerHTML = "";
});

const focused = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName;

/** Presses the button with this name as the keyboard does, with focus on it. */
async function press(name: string) {
  const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  if (!button) throw new Error(`no button named ${name}`);
  await act(async () => button.focus());
  await act(async () => button.click());
}

describe("an item's images", () => {
  it("have buttons that say which image they're for, and keep the keyboard's place", async () => {
    function Field() {
      const [images, setImages] = useState<string[] | undefined>(["/media/a.jpg", "/media/b.jpg", "/media/c.jpg"]);
      return <ImagesField value={images} onChange={setImages} />;
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<Field />));
    mounted.push(() => act(() => root.unmount()));

    await press("Move a.jpg down");
    expect(focused()).toBe("Move a.jpg down");
    await press("Move a.jpg down");
    // It's last now, so its button that moves it down is off.
    expect(focused()).toBe("Move a.jpg up");
    await press("Remove b.jpg");
    expect(document.activeElement?.closest("[data-row]")?.getAttribute("data-row")).toBe("0");
    await press("Remove c.jpg");
    await press("Remove a.jpg");
    expect(focused()).toBe("Choose");
  });
});
