// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminContext, type AdminContextValue } from "./admin-context.js";
import { ServiceSettings } from "./ai-panel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Settings = Parameters<typeof ServiceSettings>[0]["settings"];

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Form({ initial }: { initial: Settings }) {
  const [settings, setSettings] = useState(initial);
  return (
    <AdminContext.Provider value={{ account: { broker: false } } as unknown as AdminContextValue}>
      <ServiceSettings
        providers={["custom"]}
        settings={settings}
        onChange={(change) => setSettings((current) => ({ ...current, ...change }))}
      />
    </AdminContext.Provider>
  );
}

/** Types `text` into `input` as a person does, one character at a time, a second apart. */
async function type(input: HTMLInputElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  for (let end = 1; end <= text.length; end++) {
    await act(async () => {
      setValue?.call(input, text.slice(0, end));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
  }
}

describe("ServiceSettings' list of models", () => {
  it("asks a service of one's own at its new address only once the address field is left", async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(String(url));
        return new Response(JSON.stringify({ data: [{ id: "model-a" }] }), { status: 200 });
      }),
    );
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <Form
          initial={{
            provider: "custom",
            model: "",
            apiKey: "key",
            baseUrl: "https://ai.example.org/v1",
            remember: false,
          }}
        />,
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(asked).toEqual(["https://ai.example.org/v1/models"]);

    const address = container.querySelector<HTMLInputElement>('input[type="url"]');
    if (!address) throw new Error("No address field");
    await act(async () => {
      address.focus();
      address.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await type(address, "https://ai.ex");
    // Each pause in typing named an address on the way, none of which was asked.
    expect(asked).toEqual(["https://ai.example.org/v1/models"]);

    await act(async () => {
      address.blur();
      address.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(asked).toEqual(["https://ai.example.org/v1/models", "https://ai.ex/models"]);
    await act(async () => root.unmount());
  });
});
