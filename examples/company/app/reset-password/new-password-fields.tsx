"use client";

import { fieldClass, labelClass } from "@/app/account-form-styles";
import { MIN_PASSWORD_LENGTH } from "@/lib/account-limits";

export { MIN_PASSWORD_LENGTH };

/** What's wrong with a new password and its second copy, or nothing. */
export function passwordProblem(password: string, again: string): string | undefined {
  if (password.length < MIN_PASSWORD_LENGTH) return `Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password !== again) return "The two passwords aren't the same.";
  return undefined;
}

/** A new password, typed twice. */
export function NewPasswordFields() {
  return (
    <>
      <label className={labelClass}>
        New password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
          className={fieldClass}
        />
      </label>
      <label className={labelClass}>
        The same password again
        <input
          name="again"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
          className={fieldClass}
        />
      </label>
    </>
  );
}
