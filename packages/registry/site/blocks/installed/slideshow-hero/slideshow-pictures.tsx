"use client";

import { SiteImage } from "@goodfellow-cms/react";
import { useEffect, useState } from "react";

/** Runs with Preact as well as React, so sites whose Client Components all do load Preact instead (see Islands). */
export const worksWithPreact = true;

/**
 * The pictures, fading from one to the next every few seconds, with a dot for
 * each and a button that stops them. They stop while the pointer is over them
 * or the keyboard is in them, and don't change by themselves at all for
 * visitors who ask for less motion.
 */
export function SlideshowPictures({
  slides,
  seconds,
  words,
  classes,
}: {
  slides: Array<{ image: string; alt: string }>;
  seconds: number;
  words: { pause: string; play: string; picture: string };
  classes: { picture: string; controls: string; dot: string; pause: string };
}) {
  const [shown, setShown] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setStill(query.matches);
    const changed = () => setStill(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);

  const moving = slides.length > 1 && !still && !stopped;
  useEffect(() => {
    if (!moving || hovered || focused) return;
    const timer = window.setInterval(
      () => setShown((index) => (index + 1) % slides.length),
      Math.max(2, seconds) * 1000,
    );
    return () => window.clearInterval(timer);
  }, [moving, hovered, focused, slides.length, seconds]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only notices the pointer and the keyboard in it, to stop the pictures; its buttons are what visitors use
    <div
      className="absolute inset-0"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      // Chrome and Firefox also focus a button the pointer clicks, which shouldn't stop the pictures after the
      // pointer leaves, so only the keyboard's focus, which shows, counts.
      onFocus={(event) => setFocused(focusShows(event.target))}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      {slides.map((slide, index) => (
        <SiteImage
          // biome-ignore lint/suspicious/noArrayIndexKey: pictures have no ids of their own
          key={index}
          src={slide.image}
          alt={index === shown ? slide.alt : ""}
          // Pictures not shown, and ones without a description, are only there to look at.
          aria-hidden={index === shown && slide.alt ? undefined : true}
          // The first is what visitors wait for; the others show later, so they come after everything else.
          loading={index === 0 ? undefined : "lazy"}
          fetchPriority={index === 0 ? undefined : "low"}
          className={`${classes.picture} ${index === shown ? "opacity-100" : "opacity-0"}`}
        />
      ))}
      {slides.length > 1 && (
        <div className={classes.controls}>
          {!still && (
            <button type="button" onClick={() => setStopped(!stopped)} className={classes.pause}>
              {stopped ? words.play : words.pause}
            </button>
          )}
          {slides.map((slide, index) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: pictures have no ids of their own
              key={index}
              type="button"
              aria-label={`${words.picture} ${index + 1}${slide.alt ? `: ${slide.alt}` : ""}`}
              aria-current={index === shown}
              onClick={() => setShown(index)}
              // The dot lights up wherever the pointer is on its button, not only over the dot.
              className={`group ${classes.dot}`}
            >
              <span
                aria-hidden="true"
                className={`size-3 rounded-full border border-white/80 ${index === shown ? "bg-white" : "bg-black/50 group-hover:bg-white/70"}`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Whether the element's focus shows, as it does when the keyboard put it there.
 * In a browser that doesn't know `:focus-visible`, any focus counts.
 */
function focusShows(element: Element): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
}
