/**
 * Keeping a site's installed packages between its builds on GitHub Pages, so
 * a publish that changes none of them needn't install them again.
 *
 * What makes a kept copy safe is who made it, since a hash kept beside it
 * could be changed with it. `packages.yml` makes it as an artifact, from the
 * site's lockfile, running none of the site's code or its packages' own, and
 * an artifact belongs to the run that made it, which no other run can add to.
 * The build takes only one a run of `packages.yml` on its own branch made,
 * whose name has the hash of the files it was installed from, and whose
 * contents have the digest GitHub recorded. GitHub's cache would do for
 * neither: any workflow on the main branch can write to it, a plugin's task
 * included.
 */

/** The workflow that makes the copy, which only a build that found none starts. */
export const GITHUB_PACKAGES_WORKFLOW = ".github/workflows/packages.yml";

/** The build's step that finds the copy, right after checking out the site, and the one that unpacks it. */
export const KEPT_PACKAGES_STEP_ID = "kept";
export const UNPACK_PACKAGES_STEP_ID = "unpack";

/** What every copy's name starts with, which the tidying goes by. */
const PREFIX = "goodfellow-packages-";

/** The copy's name: the kind of machine it's for, and the hash of everything npm installs from. */
export const PACKAGES_ARTIFACT = `${PREFIX}node22-\${{ runner.os }}-\${{ runner.arch }}-\${{ hashFiles('package.json', 'package-lock.json', '.npmrc') }}`;

/**
 * Which copy to take, as the step's `id` and `digest`, and whether the site
 * could use one at all, as `usable`: not where its `.npmrc` lets install
 * scripts run, which the copy was made without, or where it has packages in
 * folders of its own, whose own `node_modules` the copy wouldn't have.
 */
export const KEPT_PACKAGES_STEP = `      - id: ${KEPT_PACKAGES_STEP_ID}
        # Finds the copy packages.yml keeps of the packages npm ci would install from these same files. Only one that a
        # run of packages.yml on this branch made will do: no other workflow, such as a plugin's task, can add to its runs.
        # Install scripts must be off, since the copy is made without them.
        continue-on-error: true
        env:
          GH_TOKEN: \${{ github.token }}
          NAME: ${PACKAGES_ARTIFACT}
        run: |
          grep -qx "ignore-scripts=true" .npmrc || exit 0
          jq -e '.packages | keys | all(. == "" or startswith("node_modules/"))' package-lock.json > /dev/null || exit 0
          echo "usable=true" >> "$GITHUB_OUTPUT"
          gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$NAME&per_page=30" --jq '.artifacts[] | select(.expired | not) | "\\(.id) \\(.workflow_run.id) \\(.digest)"' |
            while read -r id run digest; do
              made=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run" --jq '"\\(.path) \\(.head_branch) \\(.event) \\(.conclusion) \\(.head_repository.id == .repository.id)"' < /dev/null)
              if [ "$made" = "${GITHUB_PACKAGES_WORKFLOW} $GITHUB_REF_NAME workflow_dispatch success true" ]; then
                printf 'id=%s\\ndigest=%s\\n' "$id" "\${digest#sha256:}" >> "$GITHUB_OUTPUT"
                break
              fi
            done`;

/** The build's steps that unpack the copy or, where there's none or anything is wrong with it, install the packages. */
export const INSTALL_PACKAGES_STEPS = `      - if: steps.lockfile.outputs.stale != 'true' && steps.${KEPT_PACKAGES_STEP_ID}.outputs.id != ''
        id: ${UNPACK_PACKAGES_STEP_ID}
        # Where it isn't what GitHub recorded, or can't be unpacked, npm ci installs the packages as usual.
        continue-on-error: true
        env:
          GH_TOKEN: \${{ github.token }}
          ID: \${{ steps.${KEPT_PACKAGES_STEP_ID}.outputs.id }}
          DIGEST: \${{ steps.${KEPT_PACKAGES_STEP_ID}.outputs.digest }}
        run: |
          set -o pipefail
          gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$ID/zip" > "$RUNNER_TEMP/packages.zip"
          echo "$DIGEST  $RUNNER_TEMP/packages.zip" | sha256sum --check --quiet
          unzip -p "$RUNNER_TEMP/packages.zip" | zstd -dc | tar -xf - node_modules
          rm "$RUNNER_TEMP/packages.zip"
      - if: steps.lockfile.outputs.stale != 'true' && steps.${UNPACK_PACKAGES_STEP_ID}.outcome != 'success'
        run: npm ci`;

/** The build job's output saying that the next build could use a copy that this one didn't have. */
export const KEEP_PACKAGES_OUTPUT = `      # Whether packages.yml should keep a copy of the packages, since there was none to use.
      keep: \${{ steps.lockfile.outputs.stale != 'true' && steps.${KEPT_PACKAGES_STEP_ID}.outputs.usable == 'true' && steps.${UNPACK_PACKAGES_STEP_ID}.outcome != 'success' }}`;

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
          gh api --paginate "repos/$GITHUB_REPOSITORY/actions/artifacts?per_page=100" --jq '.artifacts[] | select((.name | startswith("${PREFIX}")) and (.expired | not)) | "\\(.id) \\(.workflow_run.id)"' |
            while read -r id run; do
              [ "$run" = "$GITHUB_RUN_ID" ] || gh api -X DELETE "repos/$GITHUB_REPOSITORY/actions/artifacts/$id" < /dev/null || echo "::warning::An older copy could not be deleted."
            done
`;
}
