// @vitest-environment happy-dom
import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "./ui.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: (() => void)[] = [];
afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function draw(element: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  mounted.push(() => act(() => root.unmount()));
  return container;
}

const settle = () => act(async () => new Promise((done) => setTimeout(done, 10)));
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((each) => each.textContent === words) as HTMLButtonElement;
const click = (words: string) => act(async () => button(words).click());

/** What browsers do for Escape: they ask the dialog with a `cancel` event, and close it unless that's prevented. */
async function pressEscape() {
  const dialog = document.querySelector("dialog");
  const cancel = new Event("cancel", { cancelable: true });
  await act(async () => {
    dialog?.dispatchEvent(cancel);
    if (!cancel.defaultPrevented) dialog?.close();
  });
}

/** A page's row whose Delete opens a dialog, which goes from the page as it's answered. */
function Screen({ deletes = false, changed }: { deletes?: boolean; changed?: boolean }) {
  const [open, setOpen] = useState(false);
  const [row, setRow] = useState(true);
  return (
    <main>
      <h1>Pages</h1>
      {row && (
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
      )}
      {open && (
        <Dialog title="Sure?" changed={changed} onClose={() => setOpen(false)}>
          <textarea aria-label="Text" />
          <input type="search" aria-label="Search" />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              if (deletes) setRow(false);
            }}
          >
            Answer
          </button>
        </Dialog>
      )}
    </main>
  );
}

async function type(selector: string) {
  await act(async () => {
    document.querySelector(selector)?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("a dialog that goes as it's answered", () => {
  it("is closed while it's still on the page, which is what gives focus back to what opened it", async () => {
    await draw(<Screen />);
    await click("Open");
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    const onPage: boolean[] = [];
    const close = dialog.close.bind(dialog);
    vi.spyOn(dialog, "close").mockImplementation(() => {
      onPage.push(dialog.isConnected);
      close();
    });
    await click("Answer");
    expect(document.querySelector("dialog")).toBeNull();
    expect(onPage).toEqual([true]);
  });

  it("puts focus on the screen's heading where what opened it went too", async () => {
    await draw(<Screen deletes />);
    await click("Open");
    await click("Answer");
    await settle();
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  it("doesn't close the dialog that took its place", async () => {
    function Steps() {
      const [step, setStep] = useState<1 | 2 | undefined>(1);
      if (!step) return null;
      return (
        <Dialog key={step} title={`Step ${step}`} onClose={() => setStep(undefined)}>
          <button type="button" onClick={() => setStep(2)}>
            Next
          </button>
        </Dialog>
      );
    }
    await draw(<Steps />);
    await click("Next");
    await settle();
    expect(document.querySelector("dialog h2")?.textContent).toBe("Step 2");
  });
});

describe("Escape in a dialog", () => {
  it("closes it where nothing in it would be lost", async () => {
    await draw(<Screen />);
    await click("Open");
    await type("input[type=search]");
    await pressEscape();
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("asks first where something was typed, and keeps it on Keep editing", async () => {
    await draw(<Screen />);
    await click("Open");
    const text = document.querySelector("textarea") as HTMLTextAreaElement;
    text.focus();
    await type("textarea");
    await pressEscape();
    expect(document.querySelector("dialog")?.open).toBe(true);
    expect(document.activeElement).toBe(button("Keep editing"));

    await click("Keep editing");
    expect(document.querySelector("dialog")?.open).toBe(true);
    expect(button("Close and lose changes")).toBeUndefined();
    expect(document.activeElement).toBe(text);

    await pressEscape();
    await click("Close and lose changes");
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("goes back to the field in React's Strict Mode too, which runs effects twice", async () => {
    // Browsers say a dialog closed a moment after it did, by when Strict Mode has opened it again.
    vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function close(this: HTMLDialogElement) {
      this.removeAttribute("open");
      setTimeout(() => this.dispatchEvent(new Event("close")), 0);
    });
    await draw(
      <StrictMode>
        <Screen />
      </StrictMode>,
    );
    await click("Open");
    await settle();
    const text = document.querySelector("textarea") as HTMLTextAreaElement;
    text.focus();
    await type("textarea");
    await pressEscape();
    await click("Keep editing");
    expect(document.activeElement).toBe(text);
  });

  it("asks where the dialog says it has changes", async () => {
    await draw(<Screen changed />);
    await click("Open");
    await pressEscape();
    expect(button("Close and lose changes")).toBeDefined();
  });

  it("lets go of a file field's own cancel", async () => {
    await draw(<Screen changed />);
    await click("Open");
    const cancel = new Event("cancel", { bubbles: true, cancelable: true });
    await act(async () => void document.querySelector("textarea")?.dispatchEvent(cancel));
    expect(cancel.defaultPrevented).toBe(false);
    expect(button("Close and lose changes")).toBeUndefined();
  });
});
