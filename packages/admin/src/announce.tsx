/**
 * One live region that's always on the page, for messages that appear and
 * go, such as "Published.". Screen readers watch a live region only once it's
 * on the page, so one that mounts already holding its text can go unread;
 * writing into this one, which has been there all along, is always read.
 */
import {
  createElement,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

type Listener = (message: string) => void;
const listeners = new Set<Listener>();

/** Has screen readers say `message` politely, after what they're saying now. */
export function announce(message: string): void {
  for (const listener of listeners) listener(message);
}

/** `announce()`, for components. */
export function useAnnounce(): (message: string) => void {
  return useCallback((message: string) => announce(message), []);
}

/**
 * The live region itself, drawn once where it stays for as long as the admin panel is open. A message is cleared
 * first, so saying the same words twice is read twice.
 */
export function LiveRegion() {
  const [message, setMessage] = useState("");
  // Listening from layout time, so status messages drawn in the same render as the region still reach it.
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener: Listener = (next) => {
      setMessage("");
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setMessage(next), 50);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (timer) clearTimeout(timer);
    };
  }, []);
  return (
    // aria-live alone, not role="status", so it isn't mistaken for the status messages screens draw themselves.
    <div className="gfa-visually-hidden" aria-live="polite" aria-atomic="true" data-gfa-live-region="">
      {message}
    </div>
  );
}

/** Parts whose words aren't part of a message: its buttons and fields are reached by moving to them. */
const UNSPOKEN = "button, input, select, textarea, progress, [aria-hidden='true']";

/** What screen readers should say for a status message: its words, without its buttons, fields, or hidden icons. */
export function spokenText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const part of copy.querySelectorAll(UNSPOKEN)) part.remove();
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** What `useStatus()` puts on a status message's element. */
export interface StatusAttributes {
  role?: "status";
  "data-gfa-status": "";
}

/**
 * Makes the element `ref` draws a status message, such as "Published." or "Loading…", that screen readers say when it
 * appears and whenever its words change, through the live region. Spread what it returns on the element. Where no
 * live region was listening when the message was first drawn (a screen drawn on its own, as in tests), the element
 * keeps `role="status"` instead, as before.
 */
export function useStatus(ref: RefObject<HTMLElement | null>): StatusAttributes {
  // Chosen once, so a message is never read once by its role and again through the region.
  const [live] = useState(() => listeners.size > 0);
  const said = useRef("");
  useEffect(() => {
    if (!live || !ref.current) return;
    const words = spokenText(ref.current);
    if (words === said.current) return;
    said.current = words;
    if (words) announce(words);
  });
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
