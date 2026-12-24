// The repository's own Review status workflow (.github/workflows/review-status.yml), run with bash against a stand-in
// for gh that answers from fixtures and applies --jq with jq, as gh does, page by page. The script uses jq too, as
// GitHub's runners have it, so these need jq installed (CI's "Install jq" step).
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";

const workflow = join(import.meta.dirname, "../../../.github/workflows/review-status.yml");
const step = (
  parse(readFileSync(workflow, "utf8")).jobs.status.steps as { run?: string; env: { [name: string]: string } }[]
)[0];
const script = step?.run ?? "";
/** How many open pull requests the workflow has one run check. */
const MAX = Number(step?.env.MAX_PULL_REQUESTS);

const HEAD = "a".repeat(40);
const REVIEW = "https://github.com/o/r/pull/7#pullrequestreview-1";

/**
 * A stand-in for gh: GET requests answer with $FIXTURES/<the address, with / and ? as _>.json, filtered with --jq where
 * it's given; a status it's asked to set is kept in $STATE/statuses.
 */
const FAKE_GH = `#!/usr/bin/env bash
args=("$@")
if [ "\${args[0]}" = api ] && [ "\${args[1]}" = --method ]; then
  shift 3
  printf '%s\\n' "$*" >> "$STATE/statuses"
  exit 0
fi
address="" filter="" slurp=""
for ((i = 0; i < \${#args[@]}; i++)); do
  case "\${args[i]}" in
    api|--paginate) ;;
    --slurp) slurp=1 ;;
    --jq) i=$((i + 1)); filter="\${args[i]}" ;;
    graphql) address=graphql ;;
    -f|-F) i=$((i + 1)) ;;
    *) [ -z "$address" ] && address="\${args[i]}" ;;
  esac
done
file="$FIXTURES/$(printf '%s' "$address" | tr '/?&=' '____').json"
[ -f "$file" ] || { echo "no fixture for $address" >&2; exit 1; }
if [ -n "$slurp" ]; then jq -s . "$file"
elif [ -n "$filter" ]; then jq -r "$filter" "$file"
else cat "$file"; fi
`;

const dirs: string[] = [];
afterEach(() => {
  for (const made of dirs.splice(0)) rmSync(made, { recursive: true, force: true });
});
// Not skipped without jq, so CI can't lose it unnoticed: say what's missing instead.
beforeAll(() => {
  if (process.platform !== "win32" && spawnSync("jq", ["--version"]).status !== 0) {
    throw new Error("These tests run the workflow's script, which needs jq on PATH: install jq.");
  }
});

/** The fixture's file name for an address, as the stand-in reads it. */
const fixture = (address: string) => `${address.replace(/[/?&=]/g, "_")}.json`;

/** An open pull request, as GitHub lists it. */
const pull = (number: number, sha: string, repository = "o/r") => ({
  number,
  head: { sha, repo: { full_name: repository } },
  html_url: `https://github.com/o/r/pull/${number}`,
  labels: [],
  draft: false,
  user: { login: "someone", type: "User" },
});

/** Runs the workflow's script for the open pull requests given, against GitHub's answers by address. */
function runFor(pulls: ReturnType<typeof pull>[], answers: Record<string, unknown>, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "review-status-"));
  dirs.push(dir);
  const bin = join(dir, "bin");
  const fixtures = join(dir, "fixtures");
  mkdirSync(bin);
  mkdirSync(fixtures);
  writeFileSync(join(bin, "gh"), FAKE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  const files = { "repos/o/r/pulls?state=open&per_page=100": pulls, ...answers };
  for (const [address, body] of Object.entries(files))
    writeFileSync(join(fixtures, fixture(address)), JSON.stringify(body));
  const result = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      STATE: dir,
      FIXTURES: fixtures,
      REPO: "o/r",
      GH_TOKEN: "x",
      CLAUDE_REVIEWS: "false",
      MAX_PULL_REQUESTS: String(MAX),
      ...env,
    },
  });
  let statuses = "";
  try {
    statuses = readFileSync(join(dir, "statuses"), "utf8");
  } catch {
    statuses = "";
  }
  return { ...result, statuses };
}

/** Runs the workflow's script for one open pull request whose CodeRabbit check passed, with CodeRabbit's reviews. */
function run(reviews: unknown[], threads: unknown[] = []) {
  return runFor([pull(7, HEAD)], {
    [`repos/o/r/commits/${HEAD}/status?per_page=100`]: { statuses: [] },
    [`repos/o/r/commits/${HEAD}/check-runs?check_name=CodeRabbit&filter=latest`]: {
      check_runs: [
        {
          app: { slug: "coderabbitai" },
          started_at: "2026-11-16T00:00:00Z",
          status: "completed",
          conclusion: "success",
          html_url: "https://github.com/o/r/runs/1",
          output: { title: "Review completed" },
        },
      ],
    },
    "repos/o/r/pulls/7/reviews?per_page=100": reviews,
    graphql: {
      data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: threads } } } },
    },
  });
}

/** A commit's hash made from a number. */
const commit = (number: number) => number.toString(16).padStart(40, "0");

/** The numbers of the pull requests a run set a status for, of those given, none of which CodeRabbit has checked. */
function checked(pulls: ReturnType<typeof pull>[], env: Record<string, string> = {}) {
  const answers: Record<string, unknown> = {};
  for (const { head } of pulls) {
    answers[`repos/o/r/commits/${head.sha}/status?per_page=100`] = { statuses: [] };
    answers[`repos/o/r/commits/${head.sha}/check-runs?check_name=CodeRabbit&filter=latest`] = { check_runs: [] };
  }
  const result = runFor(pulls, answers, env);
  expect(result.status, result.stderr).toBe(0);
  return [...result.statuses.matchAll(/repos\/o\/r\/statuses\/([0-9a-f]{40}) /g)]
    .map(([, sha]) => Number.parseInt(sha ?? "", 16))
    .sort((a, b) => a - b);
}

const review = (body: string, commit = HEAD) => ({
  user: { login: "coderabbitai[bot]" },
  commit_id: commit,
  body,
  html_url: REVIEW,
});

describe("the Review status workflow's jobs", () => {
  it("only asks for a run from a pull request's own events, so no run its checks show is ever cancelled", () => {
    const { jobs } = parse(readFileSync(workflow, "utf8")) as {
      jobs: Record<
        string,
        { if?: string; concurrency?: { group: string }; steps: { run?: string; "continue-on-error"?: boolean }[] }
      >;
    };
    // A pull request's events start only a job in no group, which GitHub never cancels; one in the status job's group
    // could be cancelled while another run waits, and would stay failing among the pull request's checks.
    // On pull_request, which GitHub keeps allowing in public repositories, never pull_request_target, and only for
    // the repository's own branches, whose token can ask for a run.
    expect(parse(readFileSync(workflow, "utf8")).on).not.toHaveProperty("pull_request_target");
    expect(jobs.ask?.if).toBe(
      "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository",
    );
    expect(jobs.ask?.concurrency).toBeUndefined();
    // On the default branch, named rather than left to gh, and tried again; a request that still fails never fails
    // the job, which would stay among the pull request's checks.
    expect(jobs.ask?.steps[0]?.run).toContain(
      'gh workflow run review-status.yml --repo "$REPO" --ref "$DEFAULT_BRANCH"',
    );
    expect(jobs.ask?.steps[0]?.run).toContain('-f pull_request="$NUMBER"');
    expect(jobs.ask?.steps[0]?.run).toMatch(/for try in 1 2 3/);
    expect(jobs.ask?.steps[0]?.["continue-on-error"]).toBe(true);
    // So does Claude's review, once it ends, whose run no event of the pull request's starts.
    const claudeReview = readFileSync(
      join(import.meta.dirname, "../../../.github/workflows/claude-review.yml"),
      "utf8",
    );
    expect(claudeReview).toContain('gh workflow run review-status.yml --ref "$DEFAULT_BRANCH" -f pull_request="$PR"');
    // The run it asks for, and every other, checks the pull requests one at a time.
    expect(jobs.status?.if).toBe(
      "github.event_name != 'pull_request' && (github.event_name != 'check_run' || github.event.check_run.app.slug == 'coderabbitai')",
    );
    expect(jobs.status?.concurrency?.group).toBe("review-status");
  });
});

describe.skipIf(process.platform === "win32")("the Review status workflow", () => {
  it("fails CodeRabbit reviewed while its review of the head commit lists findings outside the diff", () => {
    const result = run([review("> **⚠️ Outside diff range comments (2)**\n> ...")]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.statuses).toContain("state=failure");
    expect(result.statuses).toContain("CodeRabbit raised 2 findings outside the diff in this commit");
    expect(result.statuses).toContain(`target_url=${REVIEW}`);
    const one = run([review("**⚠️ Outside diff range comments (1)**")]);
    expect(one.statuses).toContain("CodeRabbit raised 1 finding outside the diff in this commit");
    // CodeRabbit's other wording, with nitpicks in the same section.
    const nitpicks = run([review("**⚠️ Outside diff range and nitpick comments (3)**")]);
    expect(nitpicks.statuses).toContain("CodeRabbit raised 3 findings outside the diff in this commit");
  });

  it("keeps failing after CodeRabbit replies in a thread, which GitHub records as a review with no body", () => {
    const result = run([
      review("**⚠️ Outside diff range comments (2)**"),
      { ...review(""), html_url: "https://github.com/o/r/pull/7#pullrequestreview-2" },
    ]);
    expect(result.statuses).toContain("CodeRabbit raised 2 findings outside the diff in this commit");
    expect(result.statuses).toContain(`target_url=${REVIEW}`);
  });

  it("doesn't count nitpicks or duplicates, which CodeRabbit's threads and labels cover", () => {
    const result = run([review("**🧹 Nitpick comments (4)**\n**♻️ Duplicate comments (1)**")]);
    expect(result.statuses).toContain("state=success");
  });

  it("passes once a newer commit's review has none, or where the review had none", () => {
    // Listed on an earlier commit's review, which a newer commit's review replaces.
    const newer = run([
      review("**⚠️ Outside diff range comments (3)**", "b".repeat(40)),
      review("No actionable comments."),
    ]);
    expect(newer.status, newer.stderr).toBe(0);
    expect(newer.statuses).toContain("state=success");
    expect(run([]).statuses).toContain("CodeRabbit reviewed this commit, and its comments are resolved");
    // CodeRabbit can pass a commit without posting a review of it: an earlier commit's findings were dealt with.
    const unposted = run([review("**⚠️ Outside diff range comments (3)**", "b".repeat(40))]);
    expect(unposted.statuses).toContain("state=success");
  });

  it("still fails for an open thread where the review lists none outside the diff", () => {
    const result = run(
      [review("Actionable comments posted: 1")],
      [
        {
          isResolved: false,
          comments: {
            nodes: [{ url: "https://github.com/o/r/pull/7#discussion_r1", author: { login: "coderabbitai" } }],
          },
        },
      ],
    );
    expect(result.statuses).toContain("1 of CodeRabbit's comments is open");
  });

  // Pull requests numbered from 1, each at a commit of its own made from its number.
  const pulls = (count: number, from = 1) =>
    Array.from({ length: count }, (_, i) => pull(from + i, commit(from + i), i % 2 ? "someone/r" : "o/r"));

  it("checks every open pull request while there are no more than the limit, and none where none is open", () => {
    expect(checked(pulls(5))).toEqual([1, 2, 3, 4, 5]);
    expect(checked([])).toEqual([]);
  });

  it("checks no more than the limit in one run, always with those its event names", () => {
    // The workflow's own limit, few enough for a run to check within its ten minutes, at five requests or so each.
    expect(MAX).toBeGreaterThan(0);
    expect(MAX).toBeLessThanOrEqual(100);
    const open = pulls(9);
    expect(checked(open, { MAX_PULL_REQUESTS: "4" })).toHaveLength(4);
    // Named with a limit of one, so the turn a run falls on can't pass this by having had them all.
    for (const number of [1, 5, 9]) {
      const named = checked(open, { EVENT_PULL_REQUEST: String(number), MAX_PULL_REQUESTS: "1" });
      expect(named).toEqual([number]);
      expect(checked(open, { EVENT_SHA: commit(number), MAX_PULL_REQUESTS: "1" })).toEqual([number]);
    }
  });

  it("checks branches here before forks, keeping up to a quarter of the places for forks", () => {
    const here = (count: number) => Array.from({ length: count }, (_, i) => pull(i + 1, commit(i + 1)));
    const forks = (count: number) => Array.from({ length: count }, (_, i) => pull(i + 21, commit(i + 21), "someone/r"));
    // However many forks' are open, every branch here is checked while there's room.
    const flooded = checked([...here(3), ...forks(12)], { MAX_PULL_REQUESTS: "4" });
    expect(flooded.slice(0, 3)).toEqual([1, 2, 3]);
    expect(flooded).toHaveLength(4);
    // However many branches are here, a fork's is still checked.
    const busy = checked([...here(9), ...forks(2)], { MAX_PULL_REQUESTS: "4" });
    expect(busy.filter((number) => number > 20)).toHaveLength(1);
    expect(busy).toHaveLength(4);
    // With no forks' open, nothing is kept for them.
    expect(checked(here(9), { MAX_PULL_REQUESTS: "4" })).toHaveLength(4);
  });

  it("takes from the event only numbers and a whole commit hash", () => {
    const open = pulls(3);
    expect(checked(open, { EVENT_PULL_REQUEST: '2" x 2;3', EVENT_SHA: "main", MAX_PULL_REQUESTS: "3" })).toEqual([
      1, 2, 3,
    ]);
    // One that isn't open is passed over.
    expect(checked(open, { EVENT_PULL_REQUEST: "99", MAX_PULL_REQUESTS: "1" })).toHaveLength(1);
  });

  it("checks every pull request at a head it checks, so their shared status says what the furthest needs", () => {
    // The one named passes, as a draft; another at its commit still waits for CodeRabbit.
    const shared = [pull(1, HEAD), { ...pull(2, HEAD), draft: true }, { ...pull(3, HEAD), draft: true }];
    const result = runFor(
      shared,
      {
        [`repos/o/r/commits/${HEAD}/status?per_page=100`]: { statuses: [] },
        [`repos/o/r/commits/${HEAD}/check-runs?check_name=CodeRabbit&filter=latest`]: { check_runs: [] },
      },
      { EVENT_PULL_REQUEST: "3", MAX_PULL_REQUESTS: "1" },
    );
    expect(result.status, result.stderr).toBe(0);
    // One status for the commit the three share.
    expect(result.statuses.trim().split("\n")).toHaveLength(1);
    expect(result.statuses).toContain("state=pending");
    expect(result.statuses).toContain("#1: Waiting for CodeRabbit");
  });
});
