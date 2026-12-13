"use client";

import { type FormEvent, useEffect, useState } from "react";
import { alertClass, fieldClass, labelClass, linkClass, submitClass } from "@/app/account-form-styles";
import { Confirmation } from "@/app/confirmation";
import { nextPath } from "@/app/sign-in/next-path";

/**
 * Asks for a reader's account, whose password is chosen from the link emailed to its address (lib/sign-up.ts). The
 * answer is the same whether or not the address already has an account, so the form never says which do.
 */
export function SignUpForm() {
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string>();
  const [signIn, setSignIn] = useState("/sign-in/");
  useEffect(() => setSignIn(`/sign-in/${location.search}`), []);

  async function signUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    setBusy(true);
    setProblem(undefined);
    try {
      const response = await fetch("/api/sign-up/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Where to go once the password is chosen: the page they came from (lib/sign-up.ts keeps it on this site).
        body: JSON.stringify({ name: String(form.get("name")), email, next: nextPath() }),
      });
      if (response.ok) return setSentTo(email);
      const { error } = (await response.json().catch(() => ({}))) as { error?: string };
      setProblem(error ?? "Signing up didn't work. Try again in a moment.");
    } catch {
      setProblem("Signing up didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <Confirmation>
        <p>
          We've sent a link to {sentTo}. Follow it within 24 hours to choose your password. If you already have an
          account here, no email comes:{" "}
          <a href={signIn} className={linkClass}>
            sign in
          </a>{" "}
          instead, or{" "}
          <a href="/reset-password/" className={linkClass}>
            choose a new password
          </a>
          .
        </p>
      </Confirmation>
    );
  }

  return (
    <form onSubmit={signUp} className="grid gap-4">
      <label className={labelClass}>
        Your name
        <input name="name" autoComplete="name" required maxLength={100} className={fieldClass} />
      </label>
      <label className={labelClass}>
        Email address
        <input name="email" type="email" autoComplete="email" required className={fieldClass} />
      </label>
      {problem && (
        <p role="alert" className={alertClass}>
          {problem}
        </p>
      )}
      <button type="submit" disabled={busy} className={submitClass}>
        {busy ? "Signing up…" : "Sign up"}
      </button>
      <p>
        Already have an account?{" "}
        <a href={signIn} className={linkClass}>
          Sign in
        </a>
      </p>
    </form>
  );
}
