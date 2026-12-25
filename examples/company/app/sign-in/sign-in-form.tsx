"use client";

import { type FormEvent, useEffect, useState } from "react";
import { authClient, TOO_MANY } from "@/lib/auth-client";
import { nextPath } from "./next-path";

export function SignInForm() {
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  // After the password, for someone who has turned on two-factor sign-in.
  const [code, setCode] = useState<"app" | "backup">();
  // Signing up keeps where to go next, which only the browser knows, since the page is the same for everyone.
  const [signUp, setSignUp] = useState("/sign-up/");
  useEffect(() => setSignUp(`/sign-up/${location.search}`), []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    setBusy(true);
    setProblem(undefined);
    try {
      const { data, error } = await authClient.signIn.email({ email, password: String(form.get("password")) });
      if (error?.status === 429) return setProblem(TOO_MANY);
      if (error) return setProblem("That email address and password don't match an account here.");
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) return setCode("app");
      location.assign(nextPath());
    } catch {
      setProblem("Signing in didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const given = String(new FormData(event.currentTarget).get("code")).replace(/\s/g, "");
    setBusy(true);
    setProblem(undefined);
    try {
      const { error } =
        code === "backup"
          ? await authClient.twoFactor.verifyBackupCode({ code: given })
          : await authClient.twoFactor.verifyTotp({ code: given });
      if (error?.status === 429) return setProblem(TOO_MANY);
      if (error?.status === 401 && error.code === "INVALID_TWO_FACTOR_COOKIE") {
        setCode(undefined);
        return setProblem("That took too long. Sign in again.");
      }
      if (error) return setProblem("That code didn't work. Check it and try again.");
      location.assign(nextPath());
    } catch {
      setProblem("Signing in didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const fieldClass = "rounded-md border border-input bg-background px-3 py-2 text-foreground pointer-coarse:text-base";
  const submitClass =
    "rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50";
  // Words in the page's own color, since red text falls back to one too faint to read here; the red edge marks it.
  const alertClass = "rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-foreground";
  const linkClass = "text-primary underline underline-offset-4 hover:opacity-80";

  if (code) {
    return (
      <form onSubmit={verify} className="grid gap-4" key={code}>
        <label className="grid gap-1 text-sm font-medium">
          {code === "app" ? "Code from your authenticator app" : "Backup code"}
          <input
            name="code"
            autoComplete="one-time-code"
            inputMode={code === "app" ? "numeric" : "text"}
            required
            className={fieldClass}
          />
        </label>
        {problem && (
          <p role="alert" className={alertClass}>
            {problem}
          </p>
        )}
        <button type="submit" disabled={busy} className={submitClass}>
          {busy ? "Checking…" : "Continue"}
        </button>
        <p className="text-sm">
          <button
            type="button"
            className={linkClass}
            onClick={() => {
              setProblem(undefined);
              setCode(code === "app" ? "backup" : "app");
            }}
          >
            {code === "app" ? "Use a backup code instead" : "Use your authenticator app instead"}
          </button>
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={signIn} className="grid gap-4">
      <label className="grid gap-1 text-sm font-medium">
        Email address
        <input name="email" type="email" autoComplete="username" required className={fieldClass} />
      </label>
      <label className="grid gap-1 text-sm font-medium">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={fieldClass} />
      </label>
      {problem && (
        <p role="alert" className={alertClass}>
          {problem}
        </p>
      )}
      <button type="submit" disabled={busy} className={submitClass}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-sm">
        <a href="/reset-password/" className={linkClass}>
          Forgot your password?
        </a>
      </p>
      <p className="text-sm text-muted-foreground">
        No account?{" "}
        <a href={signUp} className={linkClass}>
          Sign up
        </a>
      </p>
    </form>
  );
}
