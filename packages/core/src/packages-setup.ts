/**
 * Keeping a site's installed packages between its builds on GitHub Pages, so
 * a publish that changes none of them needn't install them again.
 *
 * What makes a kept copy safe is who made it, since a hash kept beside it
 * could be changed with it. `packages.yml` makes it as an artifact, from the
 * site's lockfile, running none of the site's code or its packages' own, and
 * an artifact belongs to the run that made it, which no other run can add to.
 * The build takes only one that a run of `packages.yml` made at a commit in
 * the branch it builds, whose name has the hash of the files it was installed
 * from, and whose contents have the digest GitHub recorded. The run's branch
 * name alone wouldn't do, since a tag can have the same name. GitHub's cache
 * would do for none of it: any workflow on the main branch can write to it, a
 * plugin's task included.
 */

/** The workflow that makes the copy, which only a build that found none starts. */
export const GITHUB_PACKAGES_WORKFLOW = ".github/workflows/packages.yml";

/** The build's step that finds and unpacks the copy, right after checking out the site. */
export const KEPT_PACKAGES_STEP_ID = "kept";

/** What every copy's name starts with, which the tidying goes by. */
const PREFIX = "goodfellow-packages-";

/**
 * The copy's name: the kind of machine it's for, and the hash of everything
 * npm installs from. `packages.yml` is part of it, so changing how copies are
 * made, such as the version of Node.js, makes a new one.
 */
export const PACKAGES_ARTIFACT = `${PREFIX}\${{ runner.os }}-\${{ runner.arch }}-\${{ hashFiles('package.json', 'package-lock.json', '.npmrc', '${GITHUB_PACKAGES_WORKFLOW}') }}`;

/**
 * Unpacks the copy, and says so as the step's `used`. It says `usable` where
 * the site could use one and the search for it worked, whether or not it found
 * any: not where its `.npmrc` lets install scripts run, which the copy was made
 * without, or where it has packages in folders of its own, whose own
 * `node_modules` the copy wouldn't have. It comes before Node.js is set up, so
 * npm's cache is there wherever `npm ci` has to run after all.
 */
export const KEPT_PACKAGES_STEP = `      - id: ${KEPT_PACKAGES_STEP_ID}
        # Unpacks the copy packages.yml keeps of the packages npm ci would install from these same files. Only one that a
        # run of packages.yml made at a commit of this branch will do: no other workflow, such as a plugin's task, can add
        # to its runs. Install scripts must be off, since the copy is made without them. Where there's none, or anything
        # is wrong with it, npm ci installs the packages below.
        continue-on-error: true
        env:
          GH_TOKEN: \${{ github.token }}
          NAME: ${PACKAGES_ARTIFACT}
        run: |
          set -o pipefail
          grep -E '^[[:space:]]*ignore-scripts[[:space:]]*(=|$)' .npmrc | tail -n 1 | grep -qE '=[[:space:]]*true[[:space:]]*$' || exit 0
          jq -e '.packages | keys | all(. == "" or startswith("node_modules/"))' package-lock.json > /dev/null || exit 0
          actions="repos/$GITHUB_REPOSITORY/actions"
          found=$(gh api "$actions/artifacts?name=$NAME&per_page=30" --jq '.artifacts[] | select(.expired | not) | "\\(.id) \\(.workflow_run.id) \\(.digest)"')
          copy=""
          while read -r id run digest; do
            [ -n "$id" ] || continue
            made=$(gh api "$actions/runs/$run" --jq '"\\(.path) \\(.event) \\(.conclusion) \\(.head_repository.id == .repository.id) \\(.head_sha)"')
            commit=\${made##* }
            [ "$made" = "${GITHUB_PACKAGES_WORKFLOW} workflow_dispatch success true $commit" ] || continue
            # The commit is in this branch where the branch is at it or ahead of it.
            since=$(gh api "repos/$GITHUB_REPOSITORY/compare/$commit...$(git rev-parse HEAD)?per_page=1" --jq .status) || continue
            if [ "$since" = identical ] || [ "$since" = ahead ]; then copy=$id; break; fi
          done <<< "$found"
          echo "usable=true" >> "$GITHUB_OUTPUT"
          [ -n "$copy" ] || exit 0
          gh api "$actions/artifacts/$copy/zip" > "$RUNNER_TEMP/packages.zip"
          echo "\${digest#sha256:}  $RUNNER_TEMP/packages.zip" | sha256sum --check --quiet
          # tar can stop before the padding at the end, which cat reads so that zstd isn't cut off and seen as failing.
          unzip -p "$RUNNER_TEMP/packages.zip" | zstd -dc | { tar -xf - node_modules && cat > /dev/null; }
          rm "$RUNNER_TEMP/packages.zip"
          echo "used=true" >> "$GITHUB_OUTPUT"`;

/** The build's step that installs the packages where no copy was unpacked. */
export const INSTALL_PACKAGES_STEP = `      - if: steps.lockfile.outputs.stale != 'true' && steps.${KEPT_PACKAGES_STEP_ID}.outputs.used != 'true'
        run: npm ci`;

/** The build job's output saying that the next build could use a copy that this one didn't have. */
export const KEEP_PACKAGES_OUTPUT = `      # Whether packages.yml should keep a copy of the packages, since there was none to use.
      keep: \${{ steps.lockfile.outputs.stale != 'true' && steps.${KEPT_PACKAGES_STEP_ID}.outputs.usable == 'true' && steps.${KEPT_PACKAGES_STEP_ID}.outputs.used != 'true' }}`;

/** The job that starts `packages.yml`, beside the deploy, which doesn't wait for it. */
export const KEEP_PACKAGES_JOB = `  keep-packages:
    # Where the build had to install the site's packages: has packages.yml keep a copy for the next ones, without
    # running any of the site's code.
    needs: [build, build-lockfile]
    if: \${{ !cancelled() && ((needs.build.result == 'success' && needs.build.outputs.keep == 'true') || (needs.build-lockfile.result == 'success' && needs.build-lockfile.outputs.keep == 'true')) }}
    runs-on: ubuntu-latest
    permissions:
      actions: write
    steps:
      - env:
          GH_TOKEN: \${{ github.token }}
        run: gh workflow run packages.yml --repo "$GITHUB_REPOSITORY" --ref "$GITHUB_REF_NAME" || echo "::warning::packages.yml could not be started, so the next build installs the site's packages again."`;

/** `packages.yml`, the same for every template. */
export function githubPackagesWorkflow(): string {
  return `# Keeps a copy of the site's installed packages, so publishing a change that
# leaves them alone doesn't install them again. "Deploy to GitHub Pages"
# (deploy.yml) starts it when it found no copy to use: after a change to
# package.json, package-lock.json, or .npmrc, or once GitHub deletes the copy,
# after 90 days at most. The copy is made without running any of the site's
# code or its packages' install scripts, and deploy.yml takes no other. It
# counts towards a private repository's storage for GitHub Actions. Delete this
# file, and the keep-packages job in deploy.yml, to install them every time.
# See README.md.
name: Keep packages

on:
  workflow_dispatch:

permissions: {}

concurrency:
  group: keep-packages
  cancel-in-progress: false

jobs:
  keep:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
      - uses: actions/setup-node@v5
        with:
          # The same as in deploy.yml.
          node-version: 22
          check-latest: true
          package-manager-cache: false
      # From npm itself, never GitHub's cache, which other workflows can write to.
      - run: npm ci --ignore-scripts --no-audit --no-fund
      - run: |
          set -o pipefail
          tar -cf - node_modules | zstd -T0 -q -o "$RUNNER_TEMP/packages.tar.zst"
      - uses: actions/upload-artifact@v4
        with:
          name: ${PACKAGES_ARTIFACT}
          path: \${{ runner.temp }}/packages.tar.zst
          compression-level: 0
          retention-days: 90
          # Where this run is started again.
          overwrite: true

  tidy:
    # Deletes the older copies, without running any of the site's code.
    needs: keep
    runs-on: ubuntu-latest
    permissions:
      actions: write
    steps:
      - env:
          GH_TOKEN: \${{ github.token }}
        run: |
          # All of them first, since deleting some while still listing would skip others.
          old=$(gh api --paginate "repos/$GITHUB_REPOSITORY/actions/artifacts?per_page=100" --jq '.artifacts[] | select((.name | startswith("${PREFIX}")) and (.expired | not) and .workflow_run.id != '"$GITHUB_RUN_ID"') | .id')
          for id in $old; do
            gh api -X DELETE "repos/$GITHUB_REPOSITORY/actions/artifacts/$id" || echo "::warning::An older copy could not be deleted."
          done
`;
}
