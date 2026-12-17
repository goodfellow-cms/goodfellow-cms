// @vitest-environment happy-dom
import { GitApiError, PartlyPublishedError, RateLimitError } from "@goodfellow-cms/core";
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { announce, LiveRegion } from "./announce.js";
import { strings as spanish } from "./languages/es-strings.js";
import { LeaveDialog } from "./leave-dialog.js";
import { publishErrorKind } from "./publish-failure.js";
import { hasUnsavedChanges, leave, navigate, useUnsavedChanges } from "./router.js";
import { headingText, useScreenTitle } from "./screen-title.js";
import { defaultStrings } from "./strings.js";
import { InfoBubble } from "./ui.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const wait = (ms: number) => act(async () => new Promise((done) => setTimeout(done, ms)));

const mounted: (() => void)[] = [];
afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
  document.body.innerHTML = "";
});

async function draw(element: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  mounted.push(() => act(() => root.unmount()));
  return {
    container,
    rerender: (next: React.ReactNode) => act(async () => root.render(next)),
  };
}

describe("announce", () => {
  it("writes into the live region that was on the page all along, without a role screens' own messages use", async () => {
    const { container } = await draw(<LiveRegion />);
    const region = container.querySelector("[aria-live='polite']");
    expect(region?.getAttribute("role")).toBeNull();
    announce("Copied.");
    await wait(60);
    expect(region?.textContent).toBe("Copied.");
  });
});

function Screen({ screen, heading }: { screen: string; heading: React.ReactNode }) {
  const main = useRef<HTMLElement>(null);
  useScreenTitle(main, screen, (words) => `${words} · My site`, "My site");
  return (
    <>
      <a href="#/pages">Pages</a>
      <main ref={main}>{heading}</main>
    </>
  );
}

describe("useScreenTitle", () => {
  it("names the tab after the screen's heading, and moves focus to the next screen's heading", async () => {
    const { container, rerender } = await draw(
      <Screen
        screen="pages"
        heading={
          <h1>
            Pages <code>/</code>
          </h1>
        }
      />,
    );
    await wait(0);
    expect(document.title).toBe("Pages · My site");
    container.querySelector("a")?.focus();
    await rerender(<Screen screen="settings" heading={<h1>Site settings</h1>} />);
    await wait(0);
    expect(document.title).toBe("Site settings · My site");
    expect(document.activeElement?.textContent).toBe("Site settings");
    expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
  });

  it("leaves out code and hidden icons from the name", () => {
    const heading = document.createElement("h1");
    heading.innerHTML = 'About <code>/about</code><svg aria-hidden="true"></svg>  us';
    expect(headingText(heading)).toBe("About us");
  });
});

describe("InfoBubble", () => {
  it("hides its words on Escape, until focus has left and come back", async () => {
    const { container } = await draw(
      <InfoBubble label="About forms" text="Forms send mail." href="https://example.org" />,
    );
    const bubble = container.querySelector<HTMLElement>(".gfa-info");
    const link = container.querySelector<HTMLElement>("a");
    link?.focus();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(bubble?.hasAttribute("data-dismissed")).toBe(true);
    expect(link?.textContent).toContain("(opens in a new tab)");
    await act(async () => {
      link?.blur();
      bubble?.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    });
    expect(bubble?.hasAttribute("data-dismissed")).toBe(false);
  });
});

function Dirty() {
  useUnsavedChanges(true);
  return null;
}

describe("LeaveDialog", () => {
  it("asks with buttons that say what they do, and leaves only when asked to", async () => {
    window.location.hash = "#/pages/edit";
    const { container } = await draw(
      <>
        <Dirty />
        <LeaveDialog />
      </>,
    );
    let went = true;
    await act(async () => {
      went = navigate("#/settings/general", () => true);
    });
    expect(went).toBe(false);
    expect(window.location.hash).toBe("#/pages/edit");
    const buttons = [...container.querySelectorAll("dialog button")].map((button) => button.textContent);
    expect(buttons).toEqual(["Stay on this page", "Leave and lose changes"]);
    await act(async () => (container.querySelectorAll<HTMLElement>("dialog button")[1] as HTMLElement).click());
    expect(window.location.hash).toBe("#/settings/general");
    expect(container.querySelector("dialog")).toBeNull();
  });
});

describe("leave", () => {
  it("goes on without asking once a screen's own work is published, unpublished changes or not", async () => {
    window.location.hash = "#/collections/news/settings";
    const { container } = await draw(
      <>
        <Dirty />
        <LeaveDialog />
      </>,
    );
    await act(async () => leave("#/collections"));
    expect(window.location.hash).toBe("#/collections");
    expect(container.querySelector("dialog")).toBeNull();
    expect(hasUnsavedChanges()).toBe(false);
  });
});

describe("publishErrorKind", () => {
  it("tells a lost connection, a refusal, and the host's limit apart from anything else", () => {
    expect(publishErrorKind(new TypeError("Failed to fetch"))).toBe("offline");
    expect(publishErrorKind(new TypeError("NetworkError when attempting to fetch resource."))).toBe("offline");
    expect(publishErrorKind(new TypeError("Load failed"))).toBe("offline");
    expect(publishErrorKind(new TypeError("Cannot read properties of undefined (reading 'path')"))).toBe("other");
    expect(publishErrorKind(new Error("boom"), false)).toBe("offline");
    expect(publishErrorKind(new GitApiError(403, "Forbidden"))).toBe("forbidden");
    expect(publishErrorKind(new PartlyPublishedError())).toBe("partlyPublished");
    // A draft or file someone else removed answers 404 too, so it isn't taken as lost access.
    expect(publishErrorKind(new GitApiError(404, "Not Found"))).toBe("other");
    expect(publishErrorKind(new RateLimitError(429, undefined, "GitHub"))).toBe("rateLimited");
    expect(publishErrorKind(new GitApiError(500, "Server error"))).toBe("other");
    expect(publishErrorKind(new Error("boom"))).toBe("other");
  });

  it("has a save kept on the branch reloaded before its history is checked", () => {
    // The history open beside the editor is of the site as it was loaded, so it wouldn't show the kept save.
    expect(defaultStrings["publish.partlyPublished"]).toMatch(/Reload the page, then check the site's history/);
    expect(spanish["publish.partlyPublished"]).toMatch(/Vuelve a cargar la página y revisa el historial/);
  });
});
