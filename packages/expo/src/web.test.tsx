// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shown } from "../test/webview.js";
import { TAP_WINDOW } from "./frames.js";
import { type NativeSite, NativeSiteProvider } from "./site.js";
import { WebFrame } from "./web.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLAYER = "https://www.youtube.com/embed/abc";
let root: Root | undefined;
let host: HTMLElement | undefined;
let now = 1_000_000;

beforeEach(() => {
  vi.spyOn(Date, "now").mockImplementation(() => now);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  vi.restoreAllMocks();
});

/** A frame of the player, as `os` draws it, and what it opened in the phone's browser. */
function frame(os: "ios" | "android") {
  vi.spyOn(Platform, "OS", "get").mockReturnValue(os);
  const opened: string[] = [];
  const site = {
    theme: { radius: 8, colors: { muted: "#eee" } },
    open: (url: string) => opened.push(url),
  } as unknown as NativeSite;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <NativeSiteProvider value={site}>
        <WebFrame uri={PLAYER} title="Player" />
      </NativeSiteProvider>,
    ),
  );
  const box = host.querySelector("[data-webview]");
  if (!box) throw new Error("No frame");
  const touch = (type: "touchstart" | "touchend", x: number, y: number) =>
    act(() => {
      box.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pageX: x, pageY: y }));
    });
  const go = (url: string, navigationType: string) => {
    const ask = shown.props?.onShouldStartLoadWithRequest as (request: object) => boolean;
    return ask({ url, navigationType, isTopFrame: true });
  };
  return { opened, touch, go };
}

describe("WebFrame", () => {
  it("opens a page in the phone's browser on Android only after a tap, from its end, once for each tap", () => {
    const { opened, touch, go } = frame("android");
    expect(go("https://ads.example/", "other")).toBe(false);
    // A scroll isn't a tap.
    touch("touchstart", 10, 10);
    touch("touchend", 10, 80);
    expect(go("https://ads.example/", "other")).toBe(false);
    // A long press counts from when it ends.
    touch("touchstart", 10, 10);
    now += 2000;
    touch("touchend", 12, 11);
    now += TAP_WINDOW - 100;
    expect(go("https://www.example.org/watch", "other")).toBe(false);
    // The tap was used up.
    expect(go("https://ads.example/", "other")).toBe(false);
    expect(opened).toEqual(["https://www.example.org/watch"]);
  });

  it("opens a page on iOS only where a link was tapped, after a tap", () => {
    const { opened, touch, go } = frame("ios");
    expect(go("https://ads.example/", "click")).toBe(false);
    touch("touchstart", 10, 10);
    touch("touchend", 10, 10);
    expect(go("https://ads.example/", "other")).toBe(false);
    expect(go("https://www.example.org/watch", "click")).toBe(false);
    expect(opened).toEqual(["https://www.example.org/watch"]);
  });
});
