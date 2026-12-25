/**
 * Each screen's name in the browser's tab, and focus on its heading after
 * moving to it, so screen readers say where the editor is and browser
 * history lists screens by name. The name is the screen's `h1`, which every
 * screen draws in the admin panel's language.
 */
import { type RefObject, useEffect, useRef } from "react";

/** How long a screen that's still loading has to draw its heading before focus is left where it is. */
const HEADING_WAIT_MS = 5000;

/** The screen's heading in `main`: its first `h1`. */
export function screenHeading(main: ParentNode): HTMLElement | null {
  return main.querySelector<HTMLElement>("h1");
}

/** Moves focus to the heading of the screen that's showing, for when what had it is gone. */
export function focusScreenHeading(main: ParentNode | null = document.querySelector("main")): boolean {
  const heading = main && screenHeading(main);
  if (!heading) return false;
  if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
  heading.focus();
  return true;
}

/** A heading's words, without the addresses or other code drawn beside them, on one line. */
export function headingText(heading: HTMLElement): string {
  const copy = heading.cloneNode(true) as HTMLElement;
  for (const code of copy.querySelectorAll("code, [aria-hidden='true']")) code.remove();
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Keeps `document.title` as `format(screen)` while `main` shows a screen with a heading, or `fallback` while it
 * doesn't, and moves focus to the heading each time `screen` (the route's path, not its query) changes after the
 * first. Focus moves only if it isn't already inside `main`, so a choice on a screen that changes the address,
 * such as a tab in Site Settings, keeps focus where the editor put it.
 */
export function useScreenTitle(
  main: RefObject<HTMLElement | null>,
  screen: string,
  format: (screen: string) => string,
  fallback: string,
): void {
  const formatRef = useRef(format);
  formatRef.current = format;
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;

  // The tab's name, kept up to date as screens load and rename themselves.
  useEffect(() => {
    const element = main.current;
    if (!element) return;
    const update = () => {
      const heading = screenHeading(element);
      const words = heading ? headingText(heading) : "";
      const title = words ? formatRef.current(words) : fallbackRef.current;
      if (document.title !== title) document.title = title;
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [main]);

  // Focus on the new screen's heading, once it's drawn.
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another screen moves focus to its heading
  useEffect(() => {
    const element = main.current;
    if (!element) return;
    if (first.current) {
      first.current = false;
      return;
    }
    let observer: MutationObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      observer?.disconnect();
      if (timer) clearTimeout(timer);
    };
    const focus = (): boolean => {
      if (!screenHeading(element)) return false;
      return element.contains(document.activeElement) || focusScreenHeading(element);
    };
    if (focus()) return;
    observer = new MutationObserver(() => {
      if (focus()) stop();
    });
    observer.observe(element, { childList: true, subtree: true });
    timer = setTimeout(stop, HEADING_WAIT_MS);
    return stop;
  }, [main, screen]);
}
