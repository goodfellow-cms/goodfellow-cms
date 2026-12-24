/** Follows a publish until the host says it's live, or that it failed. */
import type { DeployStatus, GitBackend } from "@goodfellow-cms/core";

/** How long after each answer the host is asked again. */
export const DEPLOY_CHECK_INTERVAL = 5_000;

/** How long the host is asked for, since each check is a few of the requests it allows an hour. */
export const DEPLOY_CHECK_LIMIT = 20 * 60_000;

/** How long one check may take: a request that never answers, as on a network that stalls, is asked again. */
export const DEPLOY_ANSWER_LIMIT = 60_000;

/**
 * Asks where a publish is up to until it's settled, then says so, once: live, failed, or unknown. One still building
 * after `DEPLOY_CHECK_LIMIT` is unknown too, never building, which would have the caller follow it again. Returns a
 * function that stops asking.
 */
export function followDeploy(
  backend: Pick<GitBackend, "deployStatus">,
  revision: string,
  settled: (status: DeployStatus) => void,
): () => void {
  const started = Date.now();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const check = async () => {
    const status = await Promise.race([
      backend.deployStatus(revision).catch((): DeployStatus => ({ state: "unknown" })),
      new Promise<DeployStatus>((resolve) => {
        timer = setTimeout(resolve, DEPLOY_ANSWER_LIMIT, { state: "building" });
      }),
    ]);
    if (stopped) return;
    clearTimeout(timer);
    if (status.state !== "building") settled(status);
    else if (Date.now() - started >= DEPLOY_CHECK_LIMIT) settled({ state: "unknown" });
    else timer = setTimeout(check, DEPLOY_CHECK_INTERVAL);
  };
  timer = setTimeout(check, DEPLOY_CHECK_INTERVAL);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
