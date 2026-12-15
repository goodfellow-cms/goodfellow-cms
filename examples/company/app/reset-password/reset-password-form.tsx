"use client";

import { type FormEvent, useEffect, useState } from "react";
import { alertClass, fieldClass, labelClass, linkClass, submitClass } from "@/app/account-form-styles";
import { Confirmation } from "@/app/confirmation";
import { authClient } from "@/lib/auth-client";
import { NewPasswordFields, passwordProblem } from "./new-password-fields";

/** Asks for an email with a link, or, with the link's token, takes the new password. */
export function ResetPasswordForm() {
  const [token, setToken] = useState<string | null>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"sent" | "changed">();

  useEffect(() => setToken(new URLSearchParams(location.search).get("token")), []);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setBusy(true);
    setProblem(undefined);
    try {
      const { error } = await authClient.requestPasswordReset({ email });
      if (error?.status === 429) return setProblem("That's too many tries for now. Wait a while, then try again.");
      // The site has no email set up (lib/auth.ts), which says nothing about the address.
      if (error?.status === 503) {
        return setProblem("This site can't send password reset emails yet. Ask one of its admins for help.");
      }
      if (error) {
        return setProblem(
          "We couldn't send the email just now. Try again in a moment, and if it keeps happening, ask one of the site's admins.",
        );
      }
      // The same whether or not the address has an account here, so nobody can find out which do.
      setDone("sent");
    } catch {
      setProblem("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    const mismatch = passwordProblem(password, String(form.get("again")));
    if (mismatch) return setProblem(mismatch);
    setBusy(true);
    setProblem(undefined);
    try {
      const { error } = await authClient.resetPassword({ newPassword: password, token: token ?? "" });
      if (error?.status === 409)
        return setProblem("Your password is being changed at the moment. Try again in a moment.");
      if (error) return setProblem("That reset link has run out or was already used. Ask for a new one below.");
      setDone("changed");
    } catch {
      setProblem("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (token === undefined) return null;
  if (done === "sent") {
    return (
      <Confirmation>
        <p>
          If that address has an account here, we've sent it a link to choose a new password. It works for 30 minutes.
          If nothing arrives, check your spam folder, try again later, or ask one of the site's admins for help.
        </p>
      </Confirmation>
    );
  }
  if (done === "changed") {
    return (
      <Confirmation>
        <p>
          Your password is changed, and you're signed out everywhere.{" "}
          <a href="/sign-in/" className={linkClass}>
            Sign in
          </a>{" "}
          with the new one.
        </p>
      </Confirmation>
    );
  }
  if (token) {
    return (
      <form onSubmit={change} className="grid gap-4">
        <NewPasswordFields />
        {problem && (
          <p role="alert" className={alertClass}>
            {problem}
          </p>
        )}
        <button type="submit" disabled={busy} className={submitClass}>
          {busy ? "Changing your password…" : "Change my password"}
        </button>
        <p>
          <a href="/reset-password/" className={linkClass}>
            Ask for a new link
          </a>
        </p>
      </form>
    );
  }
  return (
    <form onSubmit={ask} className="grid gap-4">
      <p>We'll email you a link to choose a new password.</p>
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
        {busy ? "Sending…" : "Send me a link"}
      </button>
    </form>
  );
}
