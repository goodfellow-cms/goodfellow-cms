// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GitApiError, PartlyPublishedError, RateLimitError } from "@goodfellow-cms/core";
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { announce, LiveRegion, StatusMessage } from "./announce.js";
import { strings as spanish } from "./languages/es-strings.js";
import { LeaveDialog } from "./leave-dialog.js";
import { publishErrorKind } from "./publish-failure.js";
import { hasUnsavedChanges, leave, navigate, useUnsavedChanges } from "./router.js";
import { headingText, useScreenTitle } from "./screen-title.js";
import { defaultStrings } from "./strings.js";
import { Dialog, InfoBubble, PublishedNotice } from "./ui.js";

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

describe("StatusMessage", () => {
  const region = () => document.querySelector("[data-gfa-live-region]");

  it("is said through the live region that was there first, and stays on screen with no role", async () => {
    const { container, rerender } = await draw(
      <>
        <LiveRegion />
        <div />
      </>,
    );
    await rerender(
      <>
        <LiveRegion />
        <div>
          <StatusMessage as="div" className="gfa-notice">
            <p>Someone else published this page.</p>
            <button type="button">Load theirs</button>
          </StatusMessage>
        </div>
      </>,
    );
    await wait(60);
    const message = container.querySelector("[data-gfa-status]");
    expect(message?.tagName).toBe("DIV");
    expect(message?.className).toBe("gfa-notice");
    expect(message?.getAttribute("role")).toBeNull();
    expect(message?.textContent).toBe("Someone else published this page.Load theirs");
    expect(region()?.textContent).toBe("Someone else published this page.");
  });

  it("is said again when its words change, but not when it only draws again", async () => {
    const { rerender } = await draw(<Copying />);
    const said: string[] = [];
    const live = region();
    const observer = new MutationObserver(() => {
      if (live?.textContent) said.push(live.textContent);
    });
    if (live) observer.observe(live, { subtree: true, childList: true, characterData: true });
    for (const done of [1, 1, 2]) {
      await rerender(<Copying done={done} />);
      await wait(60);
    }
    observer.disconnect();
    expect(said).toEqual(["Copying 1 of 3", "Copying 2 of 3"]);
  });

  it("keeps role=status where no live region is listening, as on a screen drawn on its own", async () => {
    const { container } = await draw(<StatusMessage>Loading…</StatusMessage>);
    expect(container.querySelector("p")?.getAttribute("role")).toBe("status");
  });

  it("says Published. while it's still transparent, before it's been placed", async () => {
    const { rerender } = await draw(<Publishing published={false} />);
    await rerender(<Publishing published />);
    await wait(60);
    expect(document.querySelector(".gfa-published")?.getAttribute("role")).toBeNull();
    expect(region()?.textContent).toBe("Published.");
  });

  it("says two messages that come at once both, and keeps paragraphs apart", async () => {
    const { rerender } = await draw(<LiveRegion />);
    await rerender(
      <>
        <LiveRegion />
        <StatusMessage>Published.</StatusMessage>
        <StatusMessage as="div">
          <p>someone/auth</p>
          <p>Putting it online.</p>
        </StatusMessage>
      </>,
    );
    await wait(60);
    expect(region()?.textContent).toBe("Published. someone/auth Putting it online.");
  });

  it("says nothing for a hidden copy, or for a message that went before it was said", async () => {
    const { rerender } = await draw(<LiveRegion />);
    await rerender(
      <>
        <LiveRegion />
        <div style={{ display: "none" }}>
          <StatusMessage>Hidden.</StatusMessage>
        </div>
        <StatusMessage>Copying 1 of 3</StatusMessage>
      </>,
    );
    await rerender(
      <>
        <LiveRegion />
        <div style={{ display: "none" }}>
          <StatusMessage>Hidden.</StatusMessage>
        </div>
      </>,
    );
    await wait(60);
    expect(region()?.textContent).toBe("");
  });

  it("takes its words out of the live region when it goes, but leaves another message's", async () => {
    const { rerender } = await draw(<LiveRegion />);
    await rerender(
      <>
        <LiveRegion />
        <StatusMessage>Someone else has published changes.</StatusMessage>
      </>,
    );
    await wait(60);
    expect(region()?.textContent).toBe("Someone else has published changes.");
    await rerender(<LiveRegion />);
    expect(region()?.textContent).toBe("");

    await rerender(
      <>
        <LiveRegion />
        <StatusMessage>Published.</StatusMessage>
      </>,
    );
    await wait(60);
    announce("Copied.");
    await wait(60);
    await rerender(<LiveRegion />);
    expect(region()?.textContent).toBe("Copied.");
  });

  it("keeps words said together until the last of their messages goes, and clears them when it empties", async () => {
    const { rerender } = await draw(<LiveRegion />);
    await rerender(
      <>
        <LiveRegion />
        <StatusMessage>Published.</StatusMessage>
        <StatusMessage>Putting it online.</StatusMessage>
      </>,
    );
    await wait(60);
    await rerender(
      <>
        <LiveRegion />
        <StatusMessage>{null}</StatusMessage>
        <StatusMessage>Putting it online.</StatusMessage>
      </>,
    );
    expect(region()?.textContent).toBe("Published. Putting it online.");

    await rerender(<LiveRegion />);
    await rerender(
      <>
        <LiveRegion />
        <StatusMessage>{null}</StatusMessage>
        <StatusMessage>Saving…</StatusMessage>
      </>,
    );
    await wait(60);
    expect(region()?.textContent).toBe("Saving…");
    await rerender(
      <>
        <LiveRegion />
        <StatusMessage>{null}</StatusMessage>
        <StatusMessage>{null}</StatusMessage>
      </>,
    );
    expect(region()?.textContent).toBe("");
  });

  it("is said when it's drawn in the same render as the region, as the admin panel's Loading… is", async () => {
    await draw(
      <>
        <StatusMessage>Loading…</StatusMessage>
        <LiveRegion />
      </>,
    );
    await wait(60);
    expect(document.querySelector("[data-gfa-status]")?.getAttribute("role")).toBeNull();
    expect(region()?.textContent).toBe("Loading…");
  });

  it("is said in an open dialog's own region, since the rest of the page is inert", async () => {
    const { rerender } = await draw(<LiveRegion />);
    await rerender(
      <>
        <LiveRegion />
        <Dialog title="Limits" onClose={hide}>
          <StatusMessage>Saved.</StatusMessage>
        </Dialog>
      </>,
    );
    await wait(60);
    const [page, dialog] = [...document.querySelectorAll("[data-gfa-live-region]")];
    expect(dialog?.closest("dialog")).not.toBeNull();
    expect(dialog?.textContent).toBe("Saved.");
    expect(page?.textContent).toBe("");
  });

  it("is what every admin status message uses, so none mounts with role=status of its own", () => {
    const files = readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" }).filter(
      (file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx") && !file.endsWith("announce.tsx"),
    );
    const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8");
    // Any spelling of the role, such as role={running ? "status" : undefined}.
    const role = /role(=|:\s*)(\{[^}]*)?["'`]status["'`]/;
    expect(files.filter((file) => role.test(read(file)))).toEqual([]);
  });
});

function Copying({ done }: { done?: number }) {
  return (
    <>
      <LiveRegion />
      {done !== undefined && <StatusMessage>Copying {done} of 3</StatusMessage>}
    </>
  );
}

const hide = () => undefined;

function Publishing({ published }: { published: boolean }) {
  return (
    <>
      <LiveRegion />
      <div className="gfa-header-actions">{published && <PublishedNotice onHide={hide} />}</div>
    </>
  );
}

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
