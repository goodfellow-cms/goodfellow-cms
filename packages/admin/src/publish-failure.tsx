import { GitApiError, PartlyPublishedError, RateLimitError } from "@goodfellow-cms/core";
import { useContext } from "react";
import { AdminContext } from "./admin-context.js";
import { useStrings } from "./strings.js";
import { ErrorMessage } from "./ui.js";

/** Why a publish didn't go through; `checks` has been explained by the site checks' dialog already. */
export type Failure = { reason: "conflict" | "error" | "checks"; error: unknown } | null;

/** What went wrong with a publish, so the message names a next step that fits. */
export type PublishErrorKind = "offline" | "forbidden" | "rateLimited" | "partlyPublished" | "other";

/**
 * Sorts a publish's error by its cause: the network, the host refusing this
 * account, the host's limit on requests, a save that stayed on the site, or anything else.
 */
export function publishErrorKind(error: unknown, online = globalThis.navigator?.onLine ?? true): PublishErrorKind {
  if (error instanceof PartlyPublishedError) return "partlyPublished";
  if (error instanceof RateLimitError) return "rateLimited";
  if (error instanceof GitApiError) {
    if (error.status === 429) return "rateLimited";
    // Only 403: a 404 can mean a lost repository, but also a draft or file that someone else
    // removed, and telling them to ask for access would hide that. Its details still show.
    if (error.status === 403) return "forbidden";
    return "other";
  }
  if (!online || isFetchFailure(error)) return "offline";
  return "other";
}

/**
 * What fetch rejects with, in each browser, when the request never reached the
 * host. Other TypeErrors are mistakes in the admin panel, which no connection fixes.
 */
const FETCH_FAILURES = new Set([
  "failed to fetch",
  "networkerror when attempting to fetch resource.",
  "load failed",
  "the network connection was lost.",
  "the internet connection appears to be offline.",
  "fetch failed",
]);

function isFetchFailure(error: unknown): boolean {
  return error instanceof TypeError && FETCH_FAILURES.has(error.message.trim().toLowerCase());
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
    if (kind === "partlyPublished") return t("publish.partlyPublished");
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
