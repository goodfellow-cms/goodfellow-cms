// @vitest-environment happy-dom
import type { PuckApi } from "@puckeditor/core";
import { afterEach, describe, expect, it } from "vitest";
import { defaultStrings, type Translate } from "../strings.js";
import { ADD_HINT_ID, BLOCK_ATTRIBUTE, enhanceEditor, moveBlock, placeForNewBlock, ROOT_ZONE } from "./keyboard.js";

const t: Translate = (key, values) =>
  defaultStrings[key].replace(/\{(\w+)\}/g, (match, name: string) => values?.[name] ?? match);

const config = {
  components: {
    Heading: { label: "Heading", fields: {} },
    Text: { label: "Text", fields: {} },
    Columns: {
      label: "Columns",
      fields: {
        left: { type: "slot", disallow: ["Columns"] },
        both: { type: "slot", allow: ["Text"], disallow: ["Text", "Columns"] },
        only: { type: "slot", allow: ["Text"] },
        columns: { type: "array", arrayFields: { content: { type: "slot", disallow: ["Columns"] } } },
      },
    },
    Panel: {
      label: "Panel",
      fields: {
        inner: { type: "object", objectFields: { body: { type: "slot", disallow: ["Panel"] } } },
      },
    },
  },
};
const items: Record<string, { type: string; props: Record<string, unknown> & { id: string } }> = {
  "Heading-1": { type: "Heading", props: { id: "Heading-1" } },
  "Columns-1": {
    type: "Columns",
    props: {
      id: "Columns-1",
      columns: [
        { content: [{ type: "Heading", props: { id: "H-a" } }] },
        {
          content: [
            { type: "Heading", props: { id: "H-b" } },
            { type: "Text", props: { id: "T-b" } },
          ],
        },
      ],
    },
  },
  "Panel-1": {
    type: "Panel",
    props: {
      id: "Panel-1",
      inner: {
        body: [
          { type: "Heading", props: { id: "H-1" } },
          { type: "Text", props: { id: "T-1" } },
        ],
      },
    },
  },
};

function api(itemSelector: { zone?: string; index: number } | null, dispatched: unknown[] = []) {
  return {
    config,
    appState: { ui: { itemSelector }, data: { content: [items["Heading-1"], items["Columns-1"]] } },
    getItemById: (id: string) => items[id],
    getItemBySelector: () => undefined,
    getSelectorForId: (id: string) => (items[id] ? { zone: ROOT_ZONE, index: 0 } : undefined),
    getPermissions: () => ({ insert: true, drag: true }),
    dispatch: (action: unknown) => dispatched.push(action),
    resolveDataById: () => {},
  } as unknown as PuckApi;
}

describe("placeForNewBlock", () => {
  it("goes after the chosen block when its zone takes the kind, and otherwise at the end of the page", () => {
    expect(placeForNewBlock(api(null), "Text")).toEqual({ zone: ROOT_ZONE, index: 2 });
    expect(placeForNewBlock(api({ zone: ROOT_ZONE, index: 0 }), "Text")).toEqual({ zone: ROOT_ZONE, index: 1 });
    expect(placeForNewBlock(api({ zone: "Columns-1:left", index: 0 }), "Text")).toEqual({
      zone: "Columns-1:left",
      index: 1,
    });
    expect(placeForNewBlock(api({ zone: "Columns-1:left", index: 0 }), "Columns")).toEqual({
      zone: ROOT_ZONE,
      index: 2,
    });
    // Nested object and array slot paths stay inside the nested slot when permitted.
    expect(placeForNewBlock(api({ zone: "Panel-1:inner.body", index: 0 }), "Text")).toEqual({
      zone: "Panel-1:inner.body",
      index: 1,
    });
    expect(placeForNewBlock(api({ zone: "Panel-1:inner.body", index: 0 }), "Panel")).toEqual({
      zone: ROOT_ZONE,
      index: 2,
    });
    expect(placeForNewBlock(api({ zone: "Columns-1:columns[1].content", index: 0 }), "Text")).toEqual({
      zone: "Columns-1:columns[1].content",
      index: 1,
    });
    // Explicit allow overrides the same type in disallow, and types in neither list stay allowed when disallow is set.
    expect(placeForNewBlock(api({ zone: "Columns-1:both", index: 0 }), "Text")).toEqual({
      zone: "Columns-1:both",
      index: 1,
    });
    expect(placeForNewBlock(api({ zone: "Columns-1:both", index: 0 }), "Heading")).toEqual({
      zone: "Columns-1:both",
      index: 1,
    });
    expect(placeForNewBlock(api({ zone: "Columns-1:both", index: 0 }), "Columns")).toEqual({
      zone: ROOT_ZONE,
      index: 2,
    });
    // When only allow is set, only listed types stay in the slot.
    expect(placeForNewBlock(api({ zone: "Columns-1:only", index: 0 }), "Text")).toEqual({
      zone: "Columns-1:only",
      index: 1,
    });
    expect(placeForNewBlock(api({ zone: "Columns-1:only", index: 0 }), "Heading")).toEqual({
      zone: ROOT_ZONE,
      index: 2,
    });
  });
});

describe("moveBlock", () => {
  it("reorders blocks inside nested object and array slots", () => {
    const dispatched: unknown[] = [];
    moveBlock(api(null, dispatched), { zone: "Panel-1:inner.body", index: 1 }, -1, t);
    expect(dispatched[0]).toEqual({
      type: "reorder",
      sourceIndex: 1,
      destinationIndex: 0,
      destinationZone: "Panel-1:inner.body",
    });
    const arrayDispatched: unknown[] = [];
    moveBlock(api(null, arrayDispatched), { zone: "Columns-1:columns[1].content", index: 0 }, 1, t);
    expect(arrayDispatched[0]).toEqual({
      type: "reorder",
      sourceIndex: 0,
      destinationIndex: 1,
      destinationZone: "Columns-1:columns[1].content",
    });
  });
});

describe("enhanceEditor", () => {
  let stop: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    document.body.innerHTML = "";
  });

  it("makes Puck's tabs, the block list, and canvas blocks usable from the keyboard", () => {
    document.body.innerHTML = `
      <ul><li class="_NavItem--active_x"><div class="_NavItem-link_x">Blocks</div></li>
      <li><div class="_NavItem-link_x">Outline</div></li></ul>
      <div data-puck-drawer-item tabindex="0"><div ${BLOCK_ATTRIBUTE}="Text">Text</div></div>
      <div data-puck-component="Heading-1" tabindex="0"><h2>Welcome to the long heading</h2></div>`;
    const dispatched: unknown[] = [];
    stop = enhanceEditor(document, () => api(null, dispatched), t);

    const [blocks, outline] = document.querySelectorAll<HTMLElement>("._NavItem-link_x");
    expect(blocks?.getAttribute("role")).toBe("button");
    expect(blocks?.getAttribute("aria-pressed")).toBe("true");
    expect(outline?.getAttribute("aria-pressed")).toBe("false");
    let clicked = false;
    outline?.addEventListener("click", () => {
      clicked = true;
    });
    outline?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(clicked).toBe(true);

    const item = document.querySelector<HTMLElement>("[data-puck-drawer-item]");
    expect(item?.getAttribute("aria-label")).toBe("Text");
    expect(item?.getAttribute("aria-describedby")).toBe(ADD_HINT_ID);
    item?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    expect(dispatched[0]).toEqual({
      type: "insert",
      componentType: "Text",
      destinationIndex: 2,
      destinationZone: ROOT_ZONE,
    });

    const block = document.querySelector<HTMLElement>("[data-puck-component]");
    expect(block?.getAttribute("aria-label")).toBe("Heading block");
    block?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(dispatched.at(-1)).toEqual({ type: "setUi", ui: { itemSelector: { zone: ROOT_ZONE, index: 0 } } });
  });
});
