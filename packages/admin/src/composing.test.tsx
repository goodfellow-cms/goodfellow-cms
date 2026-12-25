// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { isComposing } from "./composing.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("isComposing", () => {
  it("tells the Enter that confirms a word being composed from one that's meant for the field", async () => {
    const heard: boolean[] = [];
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<input onKeyDown={(event) => heard.push(isComposing(event))} />));
    const press = (init: KeyboardEventInit & { isComposing?: boolean; keyCode?: number }) =>
      act(async () => {
        const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...init });
        for (const name of ["isComposing", "keyCode"] as const) {
          if (init[name] !== undefined) Object.defineProperty(event, name, { value: init[name] });
        }
        container.querySelector("input")?.dispatchEvent(event);
      });
    await press({ keyCode: 13 });
    await press({ isComposing: true, keyCode: 229 });
    // Safari's, which comes just after the composing ended.
    await press({ isComposing: false, keyCode: 229 });
    expect(heard).toEqual([false, true, true]);
    await act(async () => root.unmount());
  });
});
