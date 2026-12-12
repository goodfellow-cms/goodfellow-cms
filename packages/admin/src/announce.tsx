/**
 * One live region that's always on the page, for messages that appear and
 * go, such as "Published.". Screen readers watch a live region only once it's
 * on the page, so one that mounts already holding its text can go unread;
 * writing into this one, which has been there all along, is always read.
 */
import { useCallback, useEffect, useState } from "react";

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
  useEffect(() => {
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
