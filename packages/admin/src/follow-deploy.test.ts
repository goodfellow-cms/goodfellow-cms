import type { DeployStatus } from "@goodfellow-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEPLOY_ANSWER_LIMIT, DEPLOY_CHECK_INTERVAL, DEPLOY_CHECK_LIMIT, followDeploy } from "./follow-deploy.js";

describe("followDeploy", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A host that gives these answers, the last one from then on. */
  function answering(...answers: DeployStatus[]) {
    const deployStatus = vi.fn(async () => (answers.length > 1 ? answers.shift() : answers[0]) as DeployStatus);
    return { deployStatus };
  }

  it("asks until the publish is live, and says so once", async () => {
    const backend = answering({ state: "building" }, { state: "building" }, { state: "live", detailsUrl: "/run" });
    const settled = vi.fn();
    followDeploy(backend, "abc", settled);
    await vi.advanceTimersByTimeAsync(2 * DEPLOY_CHECK_INTERVAL);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(DEPLOY_CHECK_LIMIT);
    expect(settled.mock.calls).toEqual([[{ state: "live", detailsUrl: "/run" }]]);
    expect(backend.deployStatus).toHaveBeenCalledTimes(3);
    expect(backend.deployStatus).toHaveBeenCalledWith("abc");
  });

  it("stops asking about a build that never ends, and no longer calls it building", async () => {
    const backend = answering({ state: "building", detailsUrl: "/run" });
    const settled = vi.fn();
    followDeploy(backend, "abc", settled);
    await vi.advanceTimersByTimeAsync(DEPLOY_CHECK_LIMIT);
    expect(settled.mock.calls).toEqual([[{ state: "unknown" }]]);
    const asked = backend.deployStatus.mock.calls.length;
    await vi.advanceTimersByTimeAsync(DEPLOY_CHECK_LIMIT);
    expect(backend.deployStatus).toHaveBeenCalledTimes(asked);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it("asks again where a check never answers, and still stops after the limit", async () => {
    const never = () => new Promise<DeployStatus>(() => {});
    const once = { deployStatus: vi.fn(never) };
    once.deployStatus.mockImplementationOnce(never).mockResolvedValueOnce({ state: "live" });
    const settled = vi.fn();
    followDeploy(once, "abc", settled);
    await vi.advanceTimersByTimeAsync(DEPLOY_ANSWER_LIMIT + 2 * DEPLOY_CHECK_INTERVAL);
    expect(settled.mock.calls).toEqual([[{ state: "live" }]]);

    settled.mockClear();
    followDeploy({ deployStatus: never }, "abc", settled);
    await vi.advanceTimersByTimeAsync(DEPLOY_CHECK_LIMIT + DEPLOY_ANSWER_LIMIT);
    expect(settled.mock.calls).toEqual([[{ state: "unknown" }]]);
  });

  it("says nothing once it's stopped, even with an answer on its way, and takes a failed check as unknown", async () => {
    let answer: (status: DeployStatus) => void = () => {};
    const slow = {
      deployStatus: () =>
        new Promise<DeployStatus>((resolve) => {
          answer = resolve;
        }),
    };
    const settled = vi.fn();
    const stop = followDeploy(slow, "abc", settled);
    await vi.advanceTimersByTimeAsync(DEPLOY_CHECK_INTERVAL);
    stop();
    answer({ state: "live" });
    await vi.advanceTimersByTimeAsync(DEPLOY_CHECK_INTERVAL);
    expect(settled).not.toHaveBeenCalled();

    followDeploy({ deployStatus: () => Promise.reject(new Error("offline")) }, "abc", settled);
    await vi.advanceTimersByTimeAsync(DEPLOY_CHECK_INTERVAL);
    expect(settled.mock.calls).toEqual([[{ state: "unknown" }]]);
  });
});
