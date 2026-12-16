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

/** How long after a touch in a frame a page it goes to counts as the person's: a tap's page loads in well under it. */
export const TAP_WINDOW = 1500;

/**
 * Whether the person asked for a page a frame goes to: iOS says a link was tapped (`navigationType: "click"`),
 * and on Android, where it's always `other`, the frame was touched a moment before (`touchedAt`, in `Date.now()`'s
 * terms), so a page in the frame can't send the phone to its browser on its own.
 */
export function wasTapped(
  request: { navigationType?: string },
  touchedAt: number | undefined,
  now = Date.now(),
): boolean {
  if (request.navigationType === "click") return true;
  return touchedAt !== undefined && now - touchedAt >= 0 && now - touchedAt <= TAP_WINDOW;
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
