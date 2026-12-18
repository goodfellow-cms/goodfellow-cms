import { describe, expect, it } from "vitest";
import { FRAME_ORIGINS, frameRequest, isFramedAddress, isTap, TAP_SLOP, TAP_WINDOW, wasTapped } from "./frames.js";

describe("frameRequest", () => {
  it("is asked about every address, since the WebView sends any outside its whitelist to the phone unasked", () => {
    expect(FRAME_ORIGINS).toEqual(["*"]);
  });

  const player = "https://www.youtube-nocookie.com/embed/abc";

  it("stays on the frame's site, on iOS and Android alike", () => {
    expect(frameRequest(player, { url: "https://www.youtube-nocookie.com/embed/def", isTopFrame: true })).toBe("stay");
    expect(frameRequest(player, { url: "https://www.youtube-nocookie.com/embed/def" })).toBe("stay");
    // A frame inside it, which only iOS asks about.
    expect(frameRequest(player, { url: "https://ads.example.com/", isTopFrame: false })).toBe("stay");
  });

  it("opens other web pages in the browser where they were tapped, Android included", () => {
    expect(frameRequest(player, { url: "https://www.youtube.com/watch?v=abc" }, true)).toBe("open");
    expect(frameRequest(player, { url: "https://www.youtube.com/watch?v=abc", isTopFrame: true }, true)).toBe("open");
  });

  it("never sends the phone to its browser by itself", () => {
    expect(frameRequest(player, { url: "https://www.youtube.com/watch?v=abc" })).toBe("refuse");
    expect(frameRequest(player, { url: "https://phish.example/", isTopFrame: true }, false)).toBe("refuse");
  });

  it("counts a page as the person's after a tap on the frame, and on iOS only where a link was tapped", () => {
    const now = 1_000_000;
    // iOS: a link click only with a tap a moment before, since a page's script can click a link too.
    expect(wasTapped({ navigationType: "click" }, now - 200, false, now)).toBe(true);
    expect(wasTapped({ navigationType: "click" }, undefined, false, now)).toBe(false);
    expect(wasTapped({ navigationType: "click" }, now - TAP_WINDOW - 1, false, now)).toBe(false);
    expect(wasTapped({ navigationType: "other" }, now - 200, false, now)).toBe(false);
    // Android: a tap a moment before, counted from its end.
    expect(wasTapped({ navigationType: "other" }, now - 200, true, now)).toBe(true);
    expect(wasTapped({ navigationType: "other" }, now - TAP_WINDOW, true, now)).toBe(true);
    expect(wasTapped({ navigationType: "other" }, now - TAP_WINDOW - 1, true, now)).toBe(false);
    expect(wasTapped({ navigationType: "other" }, undefined, true, now)).toBe(false);
    expect(wasTapped({}, now + 10, true, now)).toBe(false);
    // A tap ends near where it started; a scroll or a drag doesn't.
    expect(isTap({ x: 10, y: 10 }, { x: 14, y: 13 })).toBe(true);
    expect(isTap({ x: 10, y: 10 }, { x: 10, y: 10 + TAP_SLOP + 1 })).toBe(false);
    expect(isTap(undefined, { x: 10, y: 10 })).toBe(false);
  });

  it("refuses to call, write, or open other apps", () => {
    for (const url of [
      "tel:5550100",
      "mailto:a@example.org",
      "intent://scan/#Intent;scheme=zxing;end",
      "sms:5550100",
    ]) {
      expect(frameRequest(player, { url }), url).toBe("refuse");
    }
  });

  it("lets a frame inside the page load only web pages, never another app", () => {
    for (const url of [
      "about:blank",
      "about:blank#player",
      "about:srcdoc",
      "blob:https://www.youtube.com/1",
      "data:text/html,x",
    ]) {
      expect(frameRequest(player, { url, isTopFrame: false }), url).toBe("stay");
    }
    for (const url of [
      "tel:5550100",
      "intent://scan/#Intent;end",
      "http://ads.example.com/",
      "javascript:alert(1)",
      "about:blankness",
    ]) {
      expect(frameRequest(player, { url, isTopFrame: false }), url).toBe("refuse");
    }
  });

  it("frames only https: addresses", () => {
    expect(isFramedAddress(player)).toBe(true);
    for (const uri of ["http://example.com/", "file:///etc/hosts", "javascript:alert(1)", "data:text/html,x", "nope"]) {
      expect(isFramedAddress(uri), uri).toBe(false);
    }
  });
});
