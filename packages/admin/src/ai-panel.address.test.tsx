// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminContext, type AdminContextValue } from "./admin-context.js";
import { ServiceSettings } from "./ai-panel.js";
import { forgetAiKeys } from "./ai-settings.js";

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

  it("holds the address while the window is left mid-way, and lets it go with Enter", async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(String(url));
        return new Response(JSON.stringify({ data: [{ id: "model-a" }] }), { status: 200 });
      }),
    );
    const { root, container } = await draw();
    const address = field(container, 'input[type="url"]');
    await focus(address);
    await type(address, "https://ai.ex");
    // Another window is chosen, to copy the rest of the address, and this one is come back to.
    const windowFocused = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    await leave(address);
    windowFocused.mockReturnValue(true);
    await focus(address);
    await type(address, "https://ai.example.net");
    expect(asked).toEqual(["https://ai.example.org/v1/models"]);
    await act(async () => {
      address.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(asked).toEqual(["https://ai.example.org/v1/models", "https://ai.example.net/models"]);
    await act(async () => root.unmount());
  });

  it("asks with the address as it was at Enter while typing goes on, and not at an input method's Enter", async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(String(url));
        return new Response(JSON.stringify({ data: [{ id: "model-a" }] }), { status: 200 });
      }),
    );
    const { root, container } = await draw();
    const address = field(container, 'input[type="url"]');
    await focus(address);
    await type(address, "https://ai.ex");
    await press(address, "Enter", { isComposing: true });
    await type(address, "https://ai.exa");
    expect(asked).toEqual(["https://ai.example.org/v1/models"]);
    await press(address, "Enter");
    await type(address, "https://ai.exam");
    expect(asked).toEqual(["https://ai.example.org/v1/models", "https://ai.exa/models"]);
    await leave(address);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(asked).toEqual(["https://ai.example.org/v1/models", "https://ai.exa/models", "https://ai.exam/models"]);
    await act(async () => root.unmount());
  });

  it("sends a key typed by hand only once the field is left, never part of it", async () => {
    vi.useFakeTimers();
    const keys: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        keys.push(new Headers(init?.headers).get("authorization") ?? "");
        return new Response(JSON.stringify({ data: [{ id: "model-a" }] }), { status: 200 });
      }),
    );
    const { root, container } = await draw();
    expect(keys).toEqual(["Bearer key"]);
    const key = field(container, 'input[type="password"]');
    await focus(key);
    await type(key, "sk-new");
    expect(keys).toEqual(["Bearer key"]);
    await leave(key);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(keys).toEqual(["Bearer key", "Bearer sk-new"]);
    await act(async () => root.unmount());
  });

  it("drops a held key when keys are forgotten so a pending model check doesn't send it", async () => {
    vi.useFakeTimers();
    const keys: Array<string | null> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        keys.push(new Headers(init?.headers).get("authorization"));
        return new Response(JSON.stringify({ data: [{ id: "model-a" }] }), { status: 200 });
      }),
    );
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const base: Settings = {
      provider: "custom",
      model: "",
      apiKey: "key",
      baseUrl: "https://ai.example.org/v1",
      remember: false,
    };
    const render = (settings: Settings) =>
      act(async () => {
        root.render(
          <AdminContext.Provider value={{ account: { broker: false } } as unknown as AdminContextValue}>
            <ServiceSettings providers={["custom"]} settings={settings} onChange={() => {}} />
          </AdminContext.Provider>,
        );
      });
    await render(base);
    // Focus the key field while the 400 ms model-list timer is still pending, then forget the key.
    await focus(field(container, 'input[type="password"]'));
    await act(async () => {
      forgetAiKeys();
    });
    await render({ ...base, apiKey: undefined });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(keys).not.toContain("Bearer key");
    await act(async () => root.unmount());
  });

  it("drops a held key when another tab removes it from localStorage", async () => {
    vi.useFakeTimers();
    const keys: Array<string | null> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        keys.push(new Headers(init?.headers).get("authorization"));
        return new Response(JSON.stringify({ data: [{ id: "model-a" }] }), { status: 200 });
      }),
    );
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const base: Settings = {
      provider: "custom",
      model: "",
      apiKey: "key",
      baseUrl: "https://ai.example.org/v1",
      remember: true,
    };
    const render = (settings: Settings) =>
      act(async () => {
        root.render(
          <AdminContext.Provider value={{ account: { broker: false } } as unknown as AdminContextValue}>
            <ServiceSettings providers={["custom"]} settings={settings} onChange={() => {}} />
          </AdminContext.Provider>,
        );
      });
    await render(base);
    await focus(field(container, 'input[type="password"]'));
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "goodfellow.ai.key.custom",
          oldValue: "key",
          newValue: null,
          storageArea: localStorage,
        }),
      );
    });
    await render({ ...base, apiKey: undefined });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(keys).not.toContain("Bearer key");
    await act(async () => root.unmount());
  });
});

/** The form, drawn, once it has asked the service at first. */
async function draw() {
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
  return { root, container };
}

function field(container: HTMLElement, selector: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(selector);
  if (!found) throw new Error(`No ${selector}`);
  return found;
}

async function focus(input: HTMLInputElement) {
  await act(async () => {
    input.focus();
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
}

async function press(input: HTMLInputElement, key: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
}

async function leave(input: HTMLInputElement) {
  await act(async () => {
    input.blur();
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}
