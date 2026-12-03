/**
 * Parts of the GitHub workflows `planSite()` and `separateSetupFiles()` write,
 * kept as the starters' own `deploy.yml` has them: every job gets only the
 * permissions it needs, the jobs that run the site's code can only read the
 * repository and keep no credentials in it, and the jobs that publish run none
 * of the site's code.
 */
import { LOCKFILE_CHECK, LOCKFILE_WAIT_STEP } from "./lockfile-check.js";

/** The job that publishes the update, which the job that builds the site with it can't. */
export const PUBLISH_UPDATE_JOB = "publish-update";

/**
 * The files an update may change (`update()`: `package.json` and its lockfile,
 * the releases it skips, and the site files releases bring, such as the
 * Next.js starter's admin pages). `publish-update` publishes nothing else, since
 * the job that made the update ran the site's code, which could have changed any
 * file; registry blocks' code is never among them, so owners update blocks on
 * the Blocks screen.
 */
export const UPDATE_FILES: readonly string[] = [
  "package.json",
  "package-lock.json",
  "content/updates.json",
  "vercel.json",
  "app/admin/page.tsx",
  "app/admin/editor/page.tsx",
];

/** Where an update's packages may come from. */
export const UPDATE_REGISTRY = "https://registry.npmjs.org/";

/**
 * A Node.js script, on one line with no single quotes, that exits with 1 when
 * the commits since `BASE` change anything but `UPDATE_FILES`, as plain
 * files, or have `package-lock.json` take a
 * package from anywhere but npm's registry: run by `publish-update` before it
 * publishes, reading only git, never the site's packages.
 */
export const UPDATE_CHECK = [
  'const { execFileSync } = require("child_process");',
  'const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });',
  `const files = ${JSON.stringify(UPDATE_FILES)};`,
  "const refused = [];",
  'const raw = git("diff", "--no-renames", "--raw", "-z", process.env.BASE, "HEAD").split("\\0");',
  "for (let i = 0; i + 1 < raw.length; i += 2) {",
  'const mode = raw[i].split(" ")[1]; const path = raw[i + 1];',
  'const plain = ["000000", "100644", "100755"].includes(mode);',
  "if (!plain || !files.includes(path)) refused.push(path); }",
  'const found = (value, into) => { if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) { if (key === "resolved") into.add(String(item)); else found(item, into); } return into; };',
  'const lock = (rev) => { try { return JSON.parse(git("show", rev + ":package-lock.json")); } catch { return undefined; } };',
  "const before = found(lock(process.env.BASE), new Set());",
  'for (const address of found(lock("HEAD"), new Set())) {',
  `if (!before.has(address) && !address.startsWith(${JSON.stringify(UPDATE_REGISTRY)})) refused.push("package-lock.json: " + address); }`,
  'for (const path of refused) console.log("::error::The update changed what an update never does, so it was not published: " + path);',
  "process.exit(refused.length > 0 ? 1 : 0);",
].join(" ");

/** The steps that set up Node.js and install the site's packages. */
export const GITHUB_INSTALL_STEPS = `      - uses: actions/setup-node@v5
        with:
          node-version: 22
          check-latest: true
          cache: npm
      - run: npm ci`;

/**
 * The step after `npm ci` in the build jobs of the GitHub Pages setups that
 * restores what the build keeps for later builds and saves it once the build
 * succeeds: the smaller copies of the media library's photos
 * (`writeImageSizes()`' cache, in `node_modules/.cache/goodfellow/` or, for
 * Next.js, `.next/cache/goodfellow/`), so a publish makes only new photos'
 * copies, and Next.js's own cache. Each run saves its own (GitHub keeps the
 * newest), and these workflows run only on the main branch, so only its
 * builds make what its builds restore. `when` is the step's `if`.
 */
export function githubBuildCacheStep({ next, when }: { next: boolean; when?: string }): string {
  return `      # What the build keeps for later builds: ${next ? "Next.js's cache, with " : ""}the smaller copies of the media library's
      # photos, so a publish makes only new photos' copies.${next ? "\n      # Where next.config.ts sets distDir, keep that folder's cache in its place." : ""}
${when ? `      - if: ${when}\n        uses: actions/cache@v5` : "      - uses: actions/cache@v5"}
        with:
          path: ${next ? ".next/cache" : "node_modules/.cache/goodfellow"}
          key: goodfellow-build-\${{ github.run_id }}-\${{ github.run_attempt }}-\${{ github.job }}
          restore-keys: goodfellow-build-`;
}

/**
 * The expression for `setup-node`'s `cache` in jobs that check the lockfile:
 * npm's cache only where there's a lockfile, since `setup-node` fails without
 * one, which would stop the job before the check could ask for one.
 */
export const LOCKFILE_CACHE = "hashFiles('package-lock.json') != '' && 'npm' || ''";

/**
 * `GITHUB_INSTALL_STEPS` with the lockfile checked first: where it's out of
 * date, nothing is installed and the update waits, in a step of its own
 * (`LOCKFILE_WAIT_STEP`).
 */
const LOCKFILE_INSTALL_STEPS = `      - uses: actions/setup-node@v5
        with:
          node-version: 22
          check-latest: true
          # Only with a lockfile: setup-node fails without one, before the check could say so, and never
          # because package.json names npm.
          cache: \${{ ${LOCKFILE_CACHE} }}
          package-manager-cache: false
      - id: lockfile
        env:
          CHECK: '${LOCKFILE_CHECK}'
        run: if node -e "$CHECK"; then echo "current=true" >> "$GITHUB_OUTPUT"; fi
      - if: steps.lockfile.outputs.current != 'true'
        name: ${LOCKFILE_WAIT_STEP}
        run: echo "::notice::package-lock.json doesn't have every package package.json names yet, so the update waits for the next night, once it's written."
      - if: steps.lockfile.outputs.current == 'true'
        run: npm ci`;

export interface UpdateJobsOptions {
  /** The update command, such as `npx goodfellow update`. */
  update: string;
  /**
   * The nightly check, such as `npx goodfellow nightly`, which a `check` job
   * runs first each night; without one, the update runs every night.
   */
  nightly?: string;
  /** Steps after the site's own checkout, such as checking out its content. */
  checkout?: string;
  /** Steps after installing its packages, such as copying its content in. */
  prepare?: string;
  /**
   * Whether the workflow has the lockfile jobs (`githubLockfileJobs()`): the
   * update then checks the lockfile before installing anything, and where it's
   * out of date, waits for the next night, once it's written
   * (`LOCKFILE_WAIT_STEP`). Not with `prepare`.
   */
  lockfile?: boolean;
}

/**
 * The nightly update, in two jobs: `update` installs it and builds the site with
 * it, with a token that can only read the repository, and commits it without
 * publishing it; then `publish-update` publishes that commit, running none of
 * the site's code, and gives its `sha`.
 */
export function githubUpdateJobs({ update, nightly, checkout, prepare, lockfile }: UpdateJobsOptions): string {
  const checkJob = nightly
    ? `  check:
    # Each night, unless GOODFELLOW_NIGHTLY is "off": whether to build the site, and update Goodfellow first.
    if: github.event_name == 'schedule' && vars.GOODFELLOW_NIGHTLY != 'off'
    runs-on: ubuntu-latest
    permissions:
      contents: read
    outputs:
      build: \${{ steps.nightly.outputs.build }}
      update: \${{ steps.nightly.outputs.update }}
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
${checkout ? `${checkout}\n` : ""}${GITHUB_INSTALL_STEPS}
${prepare ? `${prepare}\n` : ""}      - id: nightly
        env:
          GOODFELLOW_NIGHTLY: \${{ vars.GOODFELLOW_NIGHTLY }}
        run: ${nightly}

`
    : "";
  if (lockfile && prepare) throw new Error("The update's lockfile check can't come with steps of a site's own.");
  const lockfileWait = lockfile
    ? `
    # Not while package-lock.json is out of date: the next night's runs it, once it's written.`
    : "";
  const when = nightly
    ? `    # When the nightly check finds one, and when the admin panel's Updates screen asks. It installs
    # the update and builds the site with it, but can't publish it: ${PUBLISH_UPDATE_JOB} does.${lockfileWait}
    needs: check
    if: \${{ !cancelled() && ((github.event_name == 'schedule' && needs.check.outputs.update == 'true') || (github.event_name == 'workflow_dispatch' && inputs.update != '')) }}`
    : `    # Each night, and when the admin panel's Updates screen asks. It installs
    # the update and builds the site with it, but can't publish it: ${PUBLISH_UPDATE_JOB} does.
    if: github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.update != '')`;
  return `${checkJob}  update:
${when}
    runs-on: ubuntu-latest
    permissions:
      contents: read
    outputs:
      commit: \${{ steps.update.outputs.commit }}
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
${checkout ? `${checkout}\n` : ""}${lockfile ? LOCKFILE_INSTALL_STEPS : GITHUB_INSTALL_STEPS}
${prepare ? `${prepare}\n` : ""}      - id: update
${lockfile ? "        if: steps.lockfile.outputs.current == 'true'\n" : ""}        env:
          TO: \${{ inputs.update || 'automatic' }}
        run: ${update} --commit --to "$TO"
      - if: steps.update.outputs.commit == 'true'
        run: git format-patch --binary --stdout "$GITHUB_SHA" > update.patch
      - if: steps.update.outputs.commit == 'true'
        uses: actions/upload-artifact@v4
        with:
          name: update
          path: update.patch
          retention-days: 1

  ${PUBLISH_UPDATE_JOB}:
    # Publishes the update the site built with, without running any of its code.
    needs: update
    if: needs.update.outputs.commit == 'true'
    runs-on: ubuntu-latest
    permissions:
      contents: write
    outputs:
      sha: \${{ steps.publish.outputs.sha }}
    steps:
      - uses: actions/checkout@v5
      - uses: actions/download-artifact@v4
        with:
          name: update
          path: \${{ runner.temp }}
      - id: publish
        env:
          # The update was made where the site's code ran, so only what an update changes is published.
          CHECK: '${UPDATE_CHECK}'
        run: |
          base=$(git rev-parse HEAD)
          git -c user.name="Goodfellow updates" -c user.email=updates@goodfellow.invalid am "$RUNNER_TEMP/update.patch"
          BASE="$base" node -e "$CHECK"
          git push origin "HEAD:$GITHUB_REF_NAME"
          echo "sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"
`;
}

/** A job that asks Cloudflare Pages to rebuild the site through its deploy hook, running none of the site's code. */
export function cloudflareRebuildSteps(hook: string, hookName = "the Cloudflare Pages project's deploy hook"): string {
  return `      - env:
          HOOK: \${{ secrets.${hook} }}
        run: |
          if [ -z "$HOOK" ]; then
            echo "Add ${hookName} as this repository's ${hook} secret."
            exit 1
          fi
          curl --fail --silent --show-error --request POST "$HOOK"`;
}

/**
 * The hourly check for scheduled changes, in two jobs: `check` runs the site's
 * code to find whether one has come due, with a token that can only read, and
 * `start` runs `steps`, which start the build, without any of it.
 */
export function githubScheduledJobs(options: {
  due: string;
  checkout?: string;
  prepare?: string;
  start: string;
}): string {
  return `  check:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      actions: read
    outputs:
      due: \${{ steps.due.outputs.due }}
    steps:
${
  options.checkout ??
  `      - uses: actions/checkout@v5
        with:
          persist-credentials: false`
}
${GITHUB_INSTALL_STEPS}
${options.prepare ? `${options.prepare}\n` : ""}      # Since the last check that worked.
      - id: since
        env:
          GH_TOKEN: \${{ github.token }}
        run: echo "since=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow scheduled.yml --status success --limit 1 --json startedAt --jq '.[0].startedAt' || true)" >> "$GITHUB_OUTPUT"
      - id: due
        env:
          SINCE: \${{ steps.since.outputs.since }}
        run: ${options.due} --since "$SINCE"

  start:
    # Starts the build, without running any of the site's code.
    needs: check
    if: needs.check.outputs.due == 'true'
    runs-on: ubuntu-latest
${options.start}`;
}

/**
 * The condition of a job that builds the site, or asks a host to, after the
 * nightly check (`githubUpdateJobs({ nightly })`): at night only when the
 * check says so or couldn't tell, and otherwise always. `also` adds to it.
 */
export function nightlyBuildCondition(also = ""): string {
  return `\${{ !cancelled() && (github.event_name != 'schedule' || needs.check.outputs.build == 'true' || needs.check.result == 'failure')${also} }}`;
}
