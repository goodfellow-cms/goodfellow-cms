/**
 * The parts of sites' workflows that write `package-lock.json` when
 * `package.json` names packages it doesn't have, such as a plugin installed
 * from the admin panel: `npm install --package-lock-only --ignore-scripts`,
 * which installs nothing and runs none of the packages' code, and takes only
 * releases at least `RELEASE_AGE_DAYS` old for what it adds. The starters'
 * workflows have them as written here, which a test checks.
 */
import { UPDATE_REGISTRY } from "./github-workflows.js";
import { LOCKFILE_CHECK } from "./lockfile-check.js";
import { RELEASE_AGE_DAYS } from "./npm-packages.js";

export { LOCKFILE_CHECK, LOCKFILE_WAIT_STEP } from "./lockfile-check.js";

/** The commits GitLab's prepare job made, as `git format-patch` writes them, for the publish job. */
export const PUBLISH_PATCH = "goodfellow-publish.patch";

/** The job that writes the lockfile, and the job that publishes it without running any of the site's code. */
export const LOCKFILE_JOB = "lockfile";
export const PUBLISH_LOCKFILE_JOB = "publish-lockfile";

/** Writes the lockfile, taking only releases at least `RELEASE_AGE_DAYS` old for the packages it adds. */
export const LOCKFILE_COMMAND = `npm install --package-lock-only --ignore-scripts --no-audit --no-fund --before="$(date -u -d '${RELEASE_AGE_DAYS} days ago' +%Y-%m-%dT%H:%M:%SZ)"`;

/**
 * A Node.js script, on one line with no single quotes, that exits with 1 when
 * a plugin's record says it was installed before it was `RELEASE_AGE_DAYS`
 * old (`early`), so the lockfile is written by `EARLY_COMMAND` instead.
 */
export const EARLY_CHECK =
  'const fs = require("fs"); let record; try { record = JSON.parse(fs.readFileSync("plugins/installed/installed.json", "utf8")); } catch { process.exit(0); } process.exit(Object.values(record.plugins || {}).some((plugin) => plugin && plugin.early) ? 1 : 0);';

/**
 * A Node.js script, on one line with no single quotes, that prints the
 * release of `@goodfellow-cms/core` the site's `package.json` names, such as
 * `^0.9.0`, and exits with 1 for anything else: a URL, a git repository, or an
 * alias there would have npm install whatever it names, where jobs run
 * Goodfellow's own commands from npm rather than the site's packages.
 */
export const CORE_RELEASE = String.raw`const release = (require("./package.json").dependencies || {})["@goodfellow-cms/core"]; if (!/^[~^]?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(release || "")) { console.error("package.json names @goodfellow-cms/core as " + JSON.stringify(release) + ", which is not a release from npm."); process.exit(1); } console.log(release);`;

/** Sets `core` to `CORE_RELEASE`'s release, stopping the job where there's none: a command of its own, since `&&` wouldn't. */
export const CORE_RELEASE_COMMAND = `core=$(node -e '${CORE_RELEASE}') || exit 1`;

/**
 * Writes the lockfile where a plugin was installed early, once its provenance
 * checks out (`goodfellow-early`, `writeEarlyLockfile()`), failing otherwise:
 * run from npm at the release of `@goodfellow-cms/core` the site names, never
 * from the site's own packages, which the lockfile isn't written for yet.
 */
export const EARLY_COMMAND = `${CORE_RELEASE_COMMAND}; npm exec --yes --package="@goodfellow-cms/core@$core" -- goodfellow-early`;

/**
 * A Node.js script, on one line with no single quotes, that exits with 1 when
 * the lockfile written takes a package from anywhere but npm's registry that
 * the committed one didn't, as `UPDATE_CHECK` does for updates: run before
 * it's published, reading only git and the file, never the site's packages.
 */
export const LOCKFILE_REGISTRY_CHECK = [
  'const { execFileSync } = require("child_process"); const fs = require("fs");',
  "const read = (text) => { try { return JSON.parse(text); } catch { return undefined; } };",
  'const found = (value, into) => { if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) { if (key === "resolved") into.add(String(item)); else found(item, into); } return into; };',
  'let before; try { before = read(execFileSync("git", ["show", "HEAD:package-lock.json"], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] })); } catch {}',
  "const had = found(before, new Set());",
  'const refused = [...found(read(fs.readFileSync("package-lock.json", "utf8")), new Set())].filter((address) => !had.has(address) && !address.startsWith(' +
    JSON.stringify(UPDATE_REGISTRY) +
    "));",
  'for (const address of refused) console.log("::error::package-lock.json takes a package from somewhere other than npm, so it was not published: " + address);',
  "process.exit(refused.length > 0 ? 1 : 0);",
].join(" ");

const COMMIT_AS = '-c user.name="Goodfellow" -c user.email=lockfile@goodfellow.invalid';
const COMMIT_MESSAGE = "Write package-lock.json for the packages package.json names";

/** The job that builds the site with the lockfile `publish-lockfile` published, where the build found it out of date. */
export const BUILD_LOCKFILE_JOB = "build-lockfile";

/**
 * The build job's step after setting up Node.js, before any of the site's
 * code runs: whether the lockfile has every package `package.json` names.
 * Where it doesn't, the build's other steps don't run and it says `stale`, for
 * `githubLockfileJobs({ afterBuild: true })` to write the lockfile and
 * `build-lockfile` to build the site with it, so the publishes that don't
 * change the site's packages wait for no job of their own first. It also says
 * the commit the build checked out, the branch's newest, as `ref`, which those
 * jobs check out too. `build-lockfile` checks again, since a publish made
 * while it waited may have changed `package.json`, whose own run then writes
 * the lockfile and builds the site.
 */
export const BUILD_LOCKFILE_STEP = `      - id: lockfile
        # Before any of the site's code: whether package-lock.json has every package package.json names.
        # Where it doesn't, ${LOCKFILE_JOB} writes it, ${PUBLISH_LOCKFILE_JOB} publishes it, and ${BUILD_LOCKFILE_JOB} builds the
        # site with it.
        env:
          CHECK: '${LOCKFILE_CHECK}'
        run: |
          echo "ref=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"
          node -e "$CHECK" || echo "stale=true" >> "$GITHUB_OUTPUT"`;

/**
 * The GitHub jobs: `lockfile` writes it, with a token that can only read,
 * and `publish-lockfile` publishes it and gives its `sha`, which the build
 * then checks out. A push with the workflow's own token starts no other run.
 * With `afterBuild`, they run only once the build job has found the lockfile
 * out of date (`BUILD_LOCKFILE_STEP`), as the starters' GitHub Pages setups
 * do, at the commit it found it out of date at (its `ref`, an update's where
 * one was published), so the lockfile is written for that commit and
 * published on top of it; without it, they run first, as setups whose host
 * builds every push do.
 */
export function githubLockfileJobs({ afterBuild = false }: { afterBuild?: boolean } = {}): string {
  const checkoutAt = (job: string) => (afterBuild ? `          ref: \${{ needs.${job}.outputs.ref }}\n` : "");
  const when = afterBuild
    ? `    # When the build found that package.json names packages package-lock.json doesn't have, such as a plugin
    # installed from the admin panel: writes package-lock.json, installing nothing and running none of the
    # packages' code, with releases at least ${RELEASE_AGE_DAYS} days old for what it adds. ${PUBLISH_LOCKFILE_JOB} publishes it, and
    # ${BUILD_LOCKFILE_JOB} builds the site with it.
    needs: build
    if: needs.build.outputs.stale == 'true'
`
    : `    # When package.json names packages package-lock.json doesn't have, such as a plugin installed from the
    # admin panel: writes package-lock.json, installing nothing and running none of the packages' code, with
    # releases at least ${RELEASE_AGE_DAYS} days old for what it adds. ${PUBLISH_LOCKFILE_JOB} publishes it.
`;
  return `  ${LOCKFILE_JOB}:
${when}    runs-on: ubuntu-latest
    permissions:
      contents: read
    outputs:
      changed: \${{ steps.lockfile.outputs.changed }}
${afterBuild ? `      ref: \${{ needs.build.outputs.ref }}\n` : ""}    steps:
      - uses: actions/checkout@v5
        with:
${checkoutAt("build")}          persist-credentials: false
      - uses: actions/setup-node@v5
        with:
          node-version: 22
          check-latest: true
      - id: lockfile
        env:
          CHECK: '${LOCKFILE_CHECK}'
          EARLY: '${EARLY_CHECK}'
        run: |
          if node -e "$CHECK"; then
            echo "changed=false" >> "$GITHUB_OUTPUT"
          elif node -e "$EARLY"; then
            ${LOCKFILE_COMMAND}
            echo "changed=true" >> "$GITHUB_OUTPUT"
          else
            # A plugin installed before it was ${RELEASE_AGE_DAYS} days old, which only its provenance allows:
            # checked first, and if it doesn't check out the job fails, publishing nothing.
            ${EARLY_COMMAND}
            echo "changed=true" >> "$GITHUB_OUTPUT"
          fi
      - if: steps.lockfile.outputs.changed == 'true'
        uses: actions/upload-artifact@v4
        with:
          name: lockfile
          path: package-lock.json
          retention-days: 1

  ${PUBLISH_LOCKFILE_JOB}:
    # Publishes the lockfile, without running any of the site's code.
    needs: ${LOCKFILE_JOB}
    if: needs.${LOCKFILE_JOB}.outputs.changed == 'true'
    runs-on: ubuntu-latest
    permissions:
      contents: write
    outputs:
      sha: \${{ steps.publish.outputs.sha }}
    steps:
      - uses: actions/checkout@v5
${afterBuild ? `        with:\n${checkoutAt(LOCKFILE_JOB)}` : ""}      - uses: actions/download-artifact@v4
        with:
          name: lockfile
      - id: publish
        env:
          # The lockfile was written where the site's packages were read, so it's checked before it's published.
          CHECK: '${LOCKFILE_REGISTRY_CHECK}'
        run: |
          node -e "$CHECK"
          git add package-lock.json
          git ${COMMIT_AS} commit -m "${COMMIT_MESSAGE}"
          git push origin "HEAD:$GITHUB_REF_NAME"
          echo "sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"
`;
}

/** What GitLab's jobs need for `gitlabLockfileScript()`: the check, as a variable. */
export const GITLAB_LOCKFILE_VARIABLES = `variables:
  LOCKFILE_CHECK: '${LOCKFILE_CHECK}'
  EARLY_CHECK: '${EARLY_CHECK}'
  LOCKFILE_REGISTRY_CHECK: '${LOCKFILE_REGISTRY_CHECK}'
`;

/**
 * The GitLab script of the prepare job (`gitlabPrepareJob()`), before `npm
 * ci`: writes the lockfile and commits it, for the publish job to check and
 * publish, since this job reads the site's packages. Where it writes the
 * lockfile, the job ends there, leaving it as `PUBLISH_PATCH`, so none of the
 * site's code runs after it and the publish job can publish the lockfile as it
 * was written (`gitlabPublishJob({ lockfile })`); the update waits for the
 * next pipeline, as GitHub's does (`LOCKFILE_WAIT_STEP`). With `build`, the pages
 * job's, which writes it where the publish job couldn't publish it, and
 * builds the site with it all the same, as sites' builds did before; only
 * where the job builds (`reused` is `false`), so a lockfile it can't write
 * never keeps it from publishing the live site's files again.
 */
export function gitlabLockfileScript({ build = false }: { build?: boolean } = {}): string {
  return `    # When package.json names packages package-lock.json doesn't have, such as a plugin installed from the
    # admin panel: writes package-lock.json, installing nothing and running none of the packages' code, with
    # releases at least ${RELEASE_AGE_DAYS} days old for what it adds, ${build ? "where the publish job couldn't publish it, to build the site with" : "for the publish job to publish"}.
    - |
      if ${build ? '[ "$reused" = false ] && ' : ""}! node -e "$LOCKFILE_CHECK"; then
        # A plugin installed before it was ${RELEASE_AGE_DAYS} days old is checked against its provenance first,
        # and the job fails if it doesn't check out.
        if node -e "$EARLY_CHECK"; then ${LOCKFILE_COMMAND}; else ${EARLY_COMMAND}; fi
        node -e "$LOCKFILE_REGISTRY_CHECK"
        git ${COMMIT_AS} commit -m "${COMMIT_MESSAGE}" package-lock.json${
          build
            ? ""
            : `
        # The rest of this job runs the site's code, which could change what it left, so it ends here: the publish
        # job publishes the lockfile, and the update waits for the next pipeline.
        git format-patch --binary --stdout "$CI_COMMIT_SHA..HEAD" > ${PUBLISH_PATCH}
        exit 0`
        }
      fi
`;
}
