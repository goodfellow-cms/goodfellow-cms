/**
 * One live region that's always on the page, for messages that appear and
 * go, such as "Published.". Screen readers watch a live region only once it's
 * on the page, so one that mounts already holding its text can go unread;
 * writing into this one, which has been there all along, is always read.
 */
import {
  type CSSProperties,
  createElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/** A live region on the page, and how to write into it. */
interface Region {
  element: () => HTMLElement | null;
  show: (message: string) => void;
}
const regions = new Set<Region>();

/** Messages waiting to be said, in order, each with what said it, so a newer message from it replaces its older one. */
let pending: { message: string; from: object }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
/**
 * What said the words the regions hold now, so they're cleared once the status messages that said them have gone.
 * Messages said together are cleared together, when the last of them goes, since writing what's left would say it
 * again.
 */
let held: object[] = [];
/** What said a message through `announce()`, rather than a status message of its own. */
const ANNOUNCED = {};

/**
 * The regions screen readers can reach now. A modal dialog makes the rest of the page inert, so while one is open it's
 * the region in the dialog opened last; otherwise it's those outside any dialog.
 */
function reachable(): Region[] {
  const placed = [...regions].flatMap((region) => {
    const element = region.element();
    return element ? [{ region, element }] : [];
  });
  const inDialogs = placed.filter(({ element }) => element.closest("dialog[open]"));
  const last = inDialogs[inDialogs.length - 1];
  if (last) return [last.region];
  const outside = placed.filter(({ element }) => !element.closest("dialog"));
  return (outside.length > 0 ? outside : placed).map(({ region }) => region);
}

/** Says what's waiting, together, so two messages that come at once are both said. */
function flush() {
  timer = undefined;
  const words = pending.map((item) => item.message).join(" ");
  held = pending.map((item) => item.from);
  pending = [];
  const targets = reachable();
  for (const region of regions) region.show(targets.includes(region) ? words : "");
}

function say(message: string, from: object) {
  if (regions.size === 0) return;
  pending = [...pending.filter((item) => item.from !== from), { message, from }];
  // Cleared first, so saying the same words twice is read twice.
  held = [];
  for (const region of regions) region.show("");
  if (timer) clearTimeout(timer);
  timer = setTimeout(flush, 50);
}

/**
 * Drops a message from `from` that hasn't been said yet, as when the status message that said it has gone or emptied,
 * and clears the regions if they hold its words alone, so nobody reading the page later finds a message that's no
 * longer on screen.
 */
function withdraw(from: object) {
  pending = pending.filter((item) => item.from !== from);
  if (pending.length === 0 && timer) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (held.includes(from)) {
    held = held.filter((item) => item !== from);
    if (held.length === 0) for (const region of regions) region.show("");
  }
}

/** Has screen readers say `message` politely, after what they're saying now. */
export function announce(message: string): void {
  say(message, ANNOUNCED);
}

/** `announce()`, for components. */
export function useAnnounce(): (message: string) => void {
  return useCallback((message: string) => announce(message), []);
}

/**
 * The live region itself, drawn once where it stays for as long as the admin panel is open, and once in each dialog,
 * since an open modal dialog makes the rest of the page inert. A message is cleared first, so saying the same words
 * twice is read twice.
 */
export function LiveRegion() {
  const [message, setMessage] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  // Listening from layout time, before any effects run, so status messages drawn in the same render as the region
  // find it from their own effects (see `useStatus()`).
  useLayoutEffect(() => {
    const region: Region = { element: () => ref.current, show: setMessage };
    regions.add(region);
    return () => {
      regions.delete(region);
      if (regions.size === 0) {
        pending = [];
        held = [];
        if (timer) clearTimeout(timer);
        timer = undefined;
      }
    };
  }, []);
  return (
    // aria-live alone, not role="status", so it isn't mistaken for the status messages screens draw themselves.
    <div ref={ref} className="gfa-visually-hidden" aria-live="polite" aria-atomic="true" data-gfa-live-region="">
      {message}
    </div>
  );
}

/** Parts whose words aren't part of a message: its buttons and fields are reached by moving to them. */
const UNSPOKEN = "button, input, select, textarea, progress, [aria-hidden='true']";

/** Elements that start on a line of their own, whose words mustn't run into the words around them. */
const BLOCKS = "article, aside, blockquote, br, dd, div, dl, dt, h1, h2, h3, h4, h5, h6, li, ol, p, pre, section, ul";

/** What screen readers should say for a status message: its words, without its buttons, fields, or hidden icons. */
export function spokenText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const part of copy.querySelectorAll(UNSPOKEN)) part.remove();
  for (const block of copy.querySelectorAll(BLOCKS)) {
    block.before(" ");
    block.after(" ");
  }
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** Whether a status message is on screen, rather than in a hidden copy, as Puck draws of its fields. */
function isShown(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") return false;
    if (getComputedStyle(node).display === "none") return false;
  }
  return getComputedStyle(element).visibility !== "hidden";
}

/** What `useStatus()` puts on a status message's element. */
export interface StatusAttributes {
  role?: "status";
  "data-gfa-status": "";
}

/**
 * Makes the element `ref` draws a status message, such as "Published." or "Loading…", that screen readers say when it
 * appears and whenever its words change, through the live region. Spread what it returns on the element. Where no
 * live region is listening once the message is first drawn (a screen drawn on its own, as in tests), the element
 * keeps `role="status"` instead, as before.
 */
export function useStatus(ref: RefObject<HTMLElement | null>): StatusAttributes {
  const [live, setLive] = useState(() => regions.size > 0);
  const [from] = useState(() => ({}));
  const said = useRef("");
  /** The element's text when it was last looked at, so drawing it again with the same text costs nothing. */
  const seen = useRef<string>(undefined);
  /** Watching a hidden copy, to say it once it's shown. */
  const watching = useRef<IntersectionObserver>(undefined);
  // Chosen when the message is first drawn, so it's never read once by its role and again through the region. A region
  // drawn in the same render, as the admin panel's is with "Loading…", is listening by the time effects run.
  useEffect(() => {
    if (regions.size > 0) setLive(true);
  }, []);
  useEffect(() => {
    const element = ref.current;
    if (!live || !element) return;
    /** Says the message's words if they've changed, unless it's a hidden copy; false while it's hidden. */
    const check = () => {
      const words = spokenText(element);
      if (words === said.current) return true;
      if (words && !isShown(element)) return false;
      said.current = words;
      if (words) say(words, from);
      else withdraw(from);
      return true;
    };
    // Messages in Puck's fields are drawn again on each keystroke, so their words are only worked out when they change.
    const text = element.textContent ?? "";
    if (text === seen.current) return;
    seen.current = text;
    watching.current?.disconnect();
    watching.current = undefined;
    if (check() || typeof IntersectionObserver === "undefined") return;
    // A hidden copy is said once it's shown, which can happen without drawing it again, as when Puck shows a panel.
    const observer = new IntersectionObserver(() => {
      if (check()) observer.disconnect();
    });
    observer.observe(element);
    watching.current = observer;
  });
  // A message that goes before it's said, such as progress that ends, isn't said late.
  useEffect(
    () => () => {
      withdraw(from);
      watching.current?.disconnect();
      said.current = "";
      seen.current = undefined;
    },
    [from],
  );
  return live ? { "data-gfa-status": "" } : { role: "status", "data-gfa-status": "" };
}

/** A status message's element and what can go on it. */
export interface StatusMessageProps {
  /** The element: a paragraph unless the message needs another. */
  as?: "p" | "div" | "span" | "section";
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/**
 * A status message, drawn where it's seen as before and said through the live region (see `useStatus()`). Use it in
 * place of an element with `role="status"`.
 */
export function StatusMessage({ as = "p", className, style, children }: StatusMessageProps) {
  const ref = useRef<HTMLElement>(null);
  const status = useStatus(ref);
  return createElement(as, { ref, className, style, ...status }, children);
}
