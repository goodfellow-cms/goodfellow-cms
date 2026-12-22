"use client";

import { type FormEvent, useEffect, useState } from "react";
import { alertClass, fieldClass, labelClass, linkClass, submitClass } from "@/app/account-form-styles";
import { Confirmation } from "@/app/confirmation";
import { NewPasswordFields, passwordProblem } from "@/app/reset-password/new-password-fields";
import { nextPath } from "@/app/sign-in/next-path";
import { MAX_NAME_LENGTH } from "@/lib/account-limits";

/**
 * Choosing a password with an invitation's link, or a sign-up's, which then stops working, then signing in: to edit,
 * after an invitation, or at the page a reader signed up from, which their link names. Only a sign-up's link names one,
 * and a reader gives their name here, since only someone their email reached gets this far (lib/sign-up.ts).
 */
export function AcceptInviteForm() {
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [signIn, setSignIn] = useState<string>();
  const [reader, setReader] = useState(false);
  useEffect(() => setReader(new URLSearchParams(location.search).has("next")), []);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    const mismatch = passwordProblem(password, String(form.get("again")));
    if (mismatch) return setProblem(mismatch);
    setBusy(true);
    setProblem(undefined);
    try {
      const token = new URLSearchParams(location.search).get("token") ?? "";
      const response = await fetch("/api/accept-invite/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password, ...(reader && { name: String(form.get("name")) }) }),
      });
      if (response.ok) return setSignIn(`/sign-in/?next=${encodeURIComponent(nextPath("/admin/"))}`);
      const { error } = (await response.json().catch(() => ({}))) as { error?: string };
      setProblem(error ?? "That didn't work. Try again in a moment.");
    } catch {
      setProblem("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (signIn) {
    return (
      <Confirmation>
        <p>
          Your password is set.{" "}
          <a href={signIn} className={linkClass}>
            Sign in
          </a>{" "}
          with it.
        </p>
      </Confirmation>
    );
  }
  return (
    <form onSubmit={accept} className="grid gap-4">
      {reader && (
        <label className={labelClass}>
          Your name
          <input name="name" autoComplete="name" required maxLength={MAX_NAME_LENGTH} className={fieldClass} />
        </label>
      )}
      <NewPasswordFields />
      {problem && (
        <p role="alert" className={alertClass}>
          {problem}
        </p>
      )}
      <button type="submit" disabled={busy} className={submitClass}>
        {busy ? "Setting your password…" : "Set my password"}
      </button>
    </form>
  );
}
