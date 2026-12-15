"use client";

import { type ReactNode, useEffect, useRef } from "react";

/**
 * What a form says once it's sent, in the form's place. It takes the keyboard's focus, which was on the form's button
 * and would otherwise drop to the page, so screen readers read it out: a live region shown already filled in is often
 * not read at all.
 */
export function Confirmation({ children }: { children: ReactNode }) {
  const shown = useRef<HTMLDivElement>(null);
  useEffect(() => shown.current?.focus(), []);
  return (
    <div ref={shown} tabIndex={-1} className="grid gap-4 outline-none">
      {children}
    </div>
  );
}
