/** Whether a frame may show `uri`: another site's page over `https:` only, as the frame's own address. */
export function isFramedAddress(uri: string): boolean {
  try {
    return new URL(uri).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * The WebView's `originWhitelist` for another site's page: every address, so each request reaches `frameRequest()`.
 * The library sends an address outside its whitelist to the phone (`Linking.openURL`) without asking, so a narrower
 * one would let a frame inside the page open `tel:` or another app, and refuse what pages make for themselves.
 */
export const FRAME_ORIGINS = ["*"];

/** What a frame of another site's page does with a page it's asked to go to: no React Native, so it's tested in Node. */
export type FrameRequest = "stay" | "open" | "refuse";

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host;
  } catch {
    return undefined;
  }
}

/**
 * How long after a tap in a frame ends a page it goes to counts as the person's: counted from the tap's end, so a
 * long press, or a link that goes through a redirect of its own first, still fits.
 */
export const TAP_WINDOW = 3000;

/** How far, in points, a touch may move and still be a tap, rather than a scroll or a drag. */
export const TAP_SLOP = 10;

/** A point a touch was at, in the screen's points. */
export interface TouchPoint {
  x: number;
  y: number;
}

/** Whether a touch that started at `start` and ended at `end` was a tap: it ended near where it started. */
export function isTap(start: TouchPoint | undefined, end: TouchPoint): boolean {
  return start !== undefined && Math.hypot(end.x - start.x, end.y - start.y) <= TAP_SLOP;
}

/**
 * Whether the person asked for a page a frame goes to: they tapped the frame a moment before (`tappedAt`, when the
 * tap ended, in `Date.now()`'s terms), and on iOS, which says so, a link was tapped (`navigationType: "click"`, which
 * a page's script can also cause, so it's never enough alone). Android always says `other`, so a tap is all it has.
 * A page in the frame can't send the phone to its browser on its own.
 */
export function wasTapped(
  request: { navigationType?: string },
  tappedAt: number | undefined,
  android: boolean,
  now = Date.now(),
): boolean {
  const recent = tappedAt !== undefined && now - tappedAt >= 0 && now - tappedAt <= TAP_WINDOW;
  return recent && (android || request.navigationType === "click");
}

/**
 * A frame stays on the site it shows: a page of that site, or one a frame
 * inside it goes to, loads in it; another web page opens in the phone's
 * browser, only where the person tapped (`tapped`, from `wasTapped()`); and
 * anything else is refused, since another site's page mustn't call or write to
 * anyone or open other apps (`tel:`, `intent:`), or send the phone elsewhere
 * by itself. Only iOS says which frame is going somewhere (`isTopFrame`);
 * Android asks only about the frame itself, and leaves it undefined.
 */
export function frameRequest(
  frameUri: string,
  request: { url: string; isTopFrame?: boolean },
  tapped = false,
): FrameRequest {
  // A frame inside the page, such as a player's, loads over the web, or what a page makes for itself (`about:blank`
  // with or without a fragment, `about:srcdoc`, `blob:`, and `data:`, which run with no origin of the site's own and
  // can't open another app), never another app's address.
  if (request.isTopFrame === false) {
    return /^(https:|blob:|data:|about:(blank|srcdoc)([?#]|$))/i.test(request.url) ? "stay" : "refuse";
  }
  const host = hostOf(frameUri);
  if (host !== undefined && hostOf(request.url) === host && /^https:/i.test(request.url)) return "stay";
  return tapped && /^https?:/i.test(request.url) ? "open" : "refuse";
}
