// @vitest-environment happy-dom
import { SYNCED_BLOCK, SYNCED_BLOCK_PROP } from "@goodfellow-cms/core";
import type { SiteContextValue } from "@goodfellow-cms/react";
import { type Config, type Data, Render } from "@puckeditor/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useResolvedData } from "./resolved-data.js";
import { SiteFrame } from "./site-frame.js";
import { withSyncedBlockDrawing } from "./synced-block.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A block that, like Code, renders only what its resolveData made. */
const config = {
  components: {
    Made: {
      fields: { text: { type: "text" } },
      resolveData: async (data: { props: Record<string, unknown> }) => ({
        ...data,
        props: { ...data.props, made: `made: ${data.props.text}` },
      }),
      render: ({ made }: { made?: string }) => <p>{made ?? "not made"}</p>,
    },
    [SYNCED_BLOCK]: { fields: { [SYNCED_BLOCK_PROP]: { type: "text" } }, render: () => <></> },
  },
} as unknown as Config;

const data = (text: string): Data => ({ root: { props: {} }, content: [{ type: "Made", props: { id: text, text } }] });

const mounted: (() => void)[] = [];
afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
});

async function draw(element: React.ReactNode): Promise<HTMLElement> {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(element));
  // Lets resolveData's promises settle.
  await act(async () => new Promise((done) => setTimeout(done, 0)));
  mounted.push(() => act(() => root.unmount()));
  return container;
}

describe("what the editor draws from saved data", () => {
  it("runs the header's and footer's resolveData, as preparing a page does", async () => {
    const site = { settings: { title: "Parish" } } as unknown as SiteContextValue;
    const shown = await draw(
      <SiteFrame layoutConfig={config} header={data("header")} footer={data("footer")} site={site}>
        <p>Page</p>
      </SiteFrame>,
    );
    expect(shown.querySelector("header")?.textContent).toBe("made: header");
    expect(shown.querySelector("footer")?.textContent).toBe("made: footer");
  });

  it("never shows what the data before resolved to while the data now is resolving", async () => {
    let finish: () => void = () => {};
    const slow = {
      components: {
        Made: {
          ...config.components.Made,
          resolveData: async (block: { props: Record<string, unknown> }) => {
            if (block.props.text === "b") await new Promise<void>((done) => (finish = done));
            return { ...block, props: { ...block.props, made: `made: ${block.props.text}` } };
          },
        },
      },
    } as unknown as Config;
    const metadata = {};
    const Shown = ({ shown }: { shown: Data }) => (
      <Render config={slow} data={useResolvedData(shown, slow, metadata)} />
    );
    const container = document.createElement("div");
    const root = createRoot(container);
    mounted.push(() => act(() => root.unmount()));
    const a = data("a");
    await act(async () => root.render(<Shown shown={a} />));
    await act(async () => new Promise((done) => setTimeout(done, 0)));
    expect(container.textContent).toBe("made: a");
    const b = data("b");
    await act(async () => root.render(<Shown shown={b} />));
    await act(async () => new Promise((done) => setTimeout(done, 0)));
    expect(container.textContent).toBe("not made");
    await act(async () => finish());
    await act(async () => new Promise((done) => setTimeout(done, 0)));
    expect(container.textContent).toBe("made: b");
  });

  it("runs a synced block's resolveData where it's placed", async () => {
    const drawn = withSyncedBlockDrawing(config, {
      content: {
        syncedBlocks: [
          {
            name: "notice",
            file: "content/synced-blocks/notice.json",
            content: { version: 1, title: "Notice", data: data("synced") },
          },
        ],
      },
      language: undefined,
      main: true,
      metadata: {},
      navigate: () => {},
    } as unknown as Parameters<typeof withSyncedBlockDrawing>[1]);
    const page: Data = {
      root: { props: {} },
      content: [{ type: SYNCED_BLOCK, props: { id: "placed", [SYNCED_BLOCK_PROP]: "notice" } }],
    };
    const shown = await draw(<Render config={drawn} data={page} />);
    expect(shown.querySelector("[data-gf-synced-block] [inert]")?.textContent).toBe("made: synced");
  });
});
