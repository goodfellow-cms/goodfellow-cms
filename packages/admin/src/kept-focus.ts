/** Where the keyboard's focus goes as a list's rows are removed and moved, instead of back to the top of the page. */
import { type RefObject, useEffect, useRef } from "react";

const FOCUSABLE =
  "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)";

function focusable(container: ParentNode): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => element.tabIndex >= 0);
}

/** Whether nothing on the page has focus, as after what had it was removed or turned off. */
export function focusLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

/**
 * Keeps focus in `container`, whose rows the component that calls this draws. When the control that had focus goes,
 * as a row's Remove does with the row, focus moves to what's now in its place, or the last control where nothing is.
 *
 * Returns a function for a row's buttons that move it, called just before they do: focus goes to the first of the
 * selectors that finds a control that's on, once the rows are drawn again, so it follows the row.
 */
export function useKeptFocus(container: RefObject<HTMLElement | null>): (...selectors: string[]) => void {
  const last = useRef<{ element: HTMLElement; index: number }>(undefined);
  const wanted = useRef<string[]>(undefined);

  // On every draw, since the rows can come later than what draws them, as on a screen that's still loading.
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      last.current = { element: target, index: focusable(element).indexOf(target) };
    };
    // Focus the editor moved away is let go of; what's being removed isn't on the page any more a moment later.
    const onFocusOut = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      queueMicrotask(() => {
        if (target.isConnected && last.current?.element === target) last.current = undefined;
      });
    };
    element.addEventListener("focusin", onFocusIn);
    element.addEventListener("focusout", onFocusOut);
    return () => {
      element.removeEventListener("focusin", onFocusIn);
      element.removeEventListener("focusout", onFocusOut);
    };
  });

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const selectors = wanted.current;
    wanted.current = undefined;
    for (const selector of selectors ?? []) {
      const found = element.querySelector<HTMLElement>(selector);
      if (!found || found.matches(":disabled")) continue;
      found.focus();
      return;
    }
    const lost = last.current;
    if (!lost || lost.element.isConnected || !focusLost()) return;
    const left = focusable(element);
    left[Math.min(Math.max(lost.index, 0), left.length - 1)]?.focus();
  });

  return (...selectors) => {
    wanted.current = selectors;
  };
}
