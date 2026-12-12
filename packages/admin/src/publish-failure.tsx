import { GitApiError, RateLimitError } from "@goodfellow-cms/core";
import { useContext } from "react";
import { AdminContext } from "./admin-context.js";
import { useStrings } from "./strings.js";
import { ErrorMessage } from "./ui.js";

/** Why a publish didn't go through; `checks` has been explained by the site checks' dialog already. */
export type Failure = { reason: "conflict" | "error" | "checks"; error: unknown } | null;

/** What went wrong with a publish, so the message names a next step that fits. */
export type PublishErrorKind = "offline" | "forbidden" | "rateLimited" | "other";

/**
 * Sorts a publish's error by its cause: the network, the host refusing this
 * account, the host's limit on requests, or anything else.
 */
export function publishErrorKind(error: unknown, online = globalThis.navigator?.onLine ?? true): PublishErrorKind {
  if (error instanceof RateLimitError) return "rateLimited";
  if (error instanceof GitApiError) {
    if (error.status === 429) return "rateLimited";
    // GitHub answers 404 for a repository the account can no longer see.
    if (error.status === 403 || error.status === 404) return "forbidden";
    return "other";
  }
  // fetch rejects with a TypeError when the request never reached the host.
  if (!online || error instanceof TypeError) return "offline";
  return "other";
}

/** The message for a publish that failed, by conflict or by the error's cause. */
export function usePublishErrorMessage(): (reason: "conflict" | "error", error: unknown) => string {
  const t = useStrings();
  const host = useContext(AdminContext)?.account?.hostName;
  return (reason, error) => {
    if (reason === "conflict") return t("publish.conflict");
    const kind = publishErrorKind(error);
    if (kind === "offline") return t("publish.offline");
    if (kind === "forbidden") return t("publish.forbidden");
    if (kind === "rateLimited") return host ? t("publish.rateLimited", { host }) : t("publish.rateLimitedNoHost");
    return t("publish.error");
  };
}

/** Explains why a publish from a dialog or form didn't go through. */
export function PublishFailure({ failure }: { failure: Failure }) {
  const message = usePublishErrorMessage();
  if (!failure || failure.reason === "checks") return null;
  return <ErrorMessage message={message(failure.reason, failure.error)} error={failure.error} />;
}
