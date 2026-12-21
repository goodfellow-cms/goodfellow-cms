import {
  type AvailableUpdates,
  availableUpdates,
  compareReleases,
  type GitBackend,
  INSTALLED_PLUGINS_FILE,
  type InstalledPlugins,
  inRange,
  NIGHTLY_MODES,
  type NightlyMode,
  NPM_REGISTRY,
  parseInstalledPlugins,
  parseThemeRecord,
  parseUpdateSettings,
  pluginsOutOfRange,
  releaseVersions,
  siteVersion,
  THEME_FILE,
  type ThemeRecord,
  UPDATES_FILE,
  type UpdateRun,
  type UpdateSettings,
  UpdatesError,
  type UpdatesSetup,
  VERSION_PACKAGE,
} from "@goodfellow-cms/core";
import { useCallback, useEffect, useState } from "react";
import { useAdmin, useSiteContent } from "./admin-context.js";
import { StatusMessage } from "./announce.js";
import { updateSettingsFileChange } from "./changes.js";
import { OwnerTokenActive, OwnerTokenForm } from "./owner-token.js";
import { type StringKey, type Translate, useStrings } from "./strings.js";
import { Button, ErrorMessage } from "./ui.js";

/** Where each release's changes are described. */
const RELEASES_URL = "https://github.com/goodfellow-cms/goodfellow-cms/releases";
/** How often the screen checks on an update while one is running. */
const CHECK_INTERVAL = 15_000;
/** How far the host's clock may be behind the computer's when it says when the run started. */
const START_SLACK = 2 * 60_000;
/** How long to wait for the run an update started to show before showing the last one again. */
const START_LIMIT = 10 * 60_000;
/** How many versions of `package.json` to look through for the release before this one. */
const HISTORY_DEPTH = 30;

const NIGHTLY_TEXT: Record<NightlyMode, StringKey> = {
  changed: "updates.nightly.changed",
  always: "updates.nightly.always",
  off: "updates.nightly.off",
};

const STEP_TEXT: Record<string, StringKey> = {
  provenance: "updates.failed.provenance",
  build: "updates.failed.build",
  install: "updates.failed.install",
  blocks: "updates.failed.blocks",
  publish: "updates.failed.publish",
};

/** The update settings couldn't be published. */
class SaveError extends Error {
  override name = "SaveError";
  constructor(override readonly cause: unknown) {
    super("The update settings couldn't be published.");
  }
}

function formatDate(date: string | undefined): string {
  const parsed = date ? new Date(date) : undefined;
  return parsed && !Number.isNaN(parsed.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(parsed)
    : "";
}

/** The newest release the site had before `current` that's older than it, from `package.json`'s history. */
async function previousRelease(
  versions: Pick<GitBackend, "history" | "readAt">,
  current: string,
): Promise<string | undefined> {
  const history = await versions.history("package.json", { perPage: HISTORY_DEPTH });
  for (const { revision } of history) {
    const version = siteVersion((await versions.readAt("package.json", revision)) ?? "");
    if (version && compareReleases(version, current) < 0) return version;
  }
  return undefined;
}

/** The site's Goodfellow release, the fixes and releases it can update to, and its nightly update job. */
export function UpdatesScreen() {
  const t = useStrings();
  const { updates, demo, contentOnly } = useAdmin();

  return (
    <div className="gfa-screen">
      <div className="gfa-screen-header">
        <h1>{t("settings.tab.updates")}</h1>
      </div>
      <div className="gfa-form">
        <p>{t("updates.intro")}</p>
        {demo ? (
          <p>{t("updates.demo")}</p>
        ) : contentOnly && !updates ? (
          <p>{t("updates.contentOnly")}</p>
        ) : updates ? (
          <UpdatesPanel />
        ) : (
          <p>{t("updates.local")}</p>
        )}
      </div>
    </div>
  );
}

interface Loaded {
  current?: string;
  /** The release before it, which an owner can go back to. */
  previous?: string;
  settings: UpdateSettings;
  available: AvailableUpdates;
  setup: UpdatesSetup;
  last?: UpdateRun;
  owner: boolean;
  /** When the site rebuilds overnight, where its setup can say: `mode` is unknown where the sign-in can't read it. */
  nightly?: { supported: boolean; mode?: NightlyMode };
  /** The installed theme, whose Goodfellow releases a newer release is checked against. */
  theme?: ThemeRecord;
  /** Plugins installed from the admin panel, whose Goodfellow releases updates are checked against. */
  plugins?: InstalledPlugins;
}

function UpdatesPanel() {
  const t = useStrings();
  const { updates, versions, editors, ownerAccess, account, readFile, publish, followBuild } = useAdmin();
  const { revision } = useSiteContent();
  const host = account?.hostName ?? "";
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState<unknown>();
  const [problem, setProblem] = useState<unknown>();
  // When this screen started an update: the host makes the run a moment later, so until a run that started then
  // shows, the last run is the one before.
  const [started, setStarted] = useState<number | false>(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!updates) return;
    try {
      // Where the code is kept apart from the content, its package.json says which release the site uses.
      const code = updates.code;
      const [packageJson, settingsText, metadata, setup, last, people, nightly, theme, plugins] = await Promise.all([
        code ? code.read("package.json").catch(() => undefined) : versions?.readAt("package.json", revision),
        readFile(UPDATES_FILE),
        window
          .fetch(`${NPM_REGISTRY}/${VERSION_PACKAGE}`, { headers: { accept: "application/vnd.npm.install-v1+json" } })
          .then((response) => (response.ok ? response.json() : undefined))
          .catch(() => undefined),
        updates.setup(),
        updates.lastRun(),
        editors?.list().catch(() => undefined),
        updates.nightly
          ? Promise.all([updates.nightly.supported(), updates.nightly.get().catch(() => undefined)]).then(
              ([supported, mode]) => ({ supported, ...(mode && { mode }) }),
            )
          : undefined,
        readFile(THEME_FILE)
          .then(parseThemeRecord)
          .catch(() => undefined),
        readFile(INSTALLED_PLUGINS_FILE)
          .then(parseInstalledPlugins)
          .catch(() => undefined),
      ]);
      const current = packageJson ? siteVersion(packageJson) : undefined;
      const settings = parseUpdateSettings(settingsText);
      const history = code ?? versions;
      const previous = current && history ? await previousRelease(history, current).catch(() => undefined) : undefined;
      setLoaded({
        current,
        previous,
        settings,
        available: current ? availableUpdates(current, releaseVersions(metadata), settings.skip) : {},
        setup,
        last,
        // Without a list of editors, the host decides who may update when asked.
        owner: people ? people.editors.some((editor) => editor.self && editor.role === "owner") : true,
        ...(nightly && { nightly }),
        ...(theme && { theme }),
        ...(plugins && { plugins }),
      });
      setError(undefined);
    } catch (caught) {
      setError(caught);
    }
  }, [updates, versions, editors, readFile, revision]);

  useEffect(() => {
    void load();
  }, [load]);

  // While an update runs, check on it now and then.
  const running = started !== false || loaded?.last?.state === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load(), CHECK_INTERVAL);
    return () => clearInterval(timer);
  }, [running, load]);
  useEffect(() => {
    if (!started || !loaded?.last || loaded.last.state === "running") return;
    const date = loaded.last.date ? Date.parse(loaded.last.date) : Number.NaN;
    // A run that ended since it was started, allowing for the host's clock; or, if none shows, stop asking.
    if (date >= started - START_SLACK || Number.isNaN(date) || Date.now() - started > START_LIMIT) setStarted(false);
  }, [started, loaded]);

  const act = async (run: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await run();
      after?.();
    } catch (caught) {
      setProblem(caught);
    }
    await load();
    setBusy(false);
  };
  const start = (target: string) =>
    act(
      () => updates?.start(target) ?? Promise.resolve(),
      () => setStarted(Date.now()),
    );
  /**
   * Goes back to an older release. Where the code is kept apart from the
   * content, the update can't change the content's settings, so the release
   * the site leaves is skipped here, as the update does elsewhere.
   */
  const goBack = (target: string, settings: UpdateSettings, current: string) =>
    act(
      async () => {
        await updates?.start(target);
        if (!updates?.code || settings.skip.includes(current)) return;
        const result = await publish(
          [updateSettingsFileChange({ ...settings, skip: [...settings.skip, current] })],
          t("updates.back.skip", { version: current }),
          { checks: false },
        );
        if (!result.ok) throw new SaveError(result.error);
      },
      () => setStarted(Date.now()),
    );
  const rebuild = () =>
    act(
      () => updates?.rebuild?.() ?? Promise.resolve(),
      () => {
        setRebuilding(true);
        followBuild?.();
      },
    );
  const setNightly = (mode: NightlyMode) => {
    // Shown at once; reading it back afterwards puts it right if it couldn't be changed.
    setLoaded((shown) => (shown?.nightly ? { ...shown, nightly: { ...shown.nightly, mode } } : shown));
    return act(() => updates?.nightly?.set(mode) ?? Promise.resolve());
  };
  // The settings are content, published like any other change; publishing reloads the site, and so this screen.
  const saveSettings = (settings: Pick<UpdateSettings, "automatic" | "skip">, message: string) =>
    act(async () => {
      const result = await publish([updateSettingsFileChange(settings)], message, { checks: false });
      if (!result.ok) throw new SaveError(result.error);
    });

  if (!updates) return null;
  if (error) return <ErrorMessage message={t("updates.error.load")} error={error} />;
  if (!loaded) return <StatusMessage>{t("updates.loading")}</StatusMessage>;
  const { current, previous, settings, available, setup, last, owner, nightly } = loaded;
  const needsToken = problem instanceof UpdatesError && problem.problem === "not-allowed" && ownerAccess;

  return (
    <>
      {updates.code && (
        <p>
          {t("updates.code", { place: updates.code.repo })}{" "}
          <a href={updates.code.webUrl} target="_blank" rel="noreferrer">
            {t("updates.code.link", { host })}
          </a>
        </p>
      )}
      {setup === "no-access" ? (
        <p className="gfa-notice">{t("updates.noAccess", { place: updates.code?.repo ?? "" })}</p>
      ) : (
        <p>{current ? t("updates.current", { version: current }) : t("updates.unknownVersion")}</p>
      )}
      <OwnerTokenActive onForget={() => void load()} />

      {setup === "missing" && <p className="gfa-notice">{t("updates.missing")}</p>}
      {setup === "needs-setup" && (
        <div className="gfa-notice">
          <p>{t("updates.needsSetup", { host })}</p>
          {updates.enable && (
            <Button disabled={busy} onClick={() => void act(() => updates.enable?.() ?? Promise.resolve())}>
              {t("updates.enable")}
            </Button>
          )}
        </div>
      )}

      {current && setup !== "missing" && setup !== "no-access" && (
        <>
          <h2 className="gfa-section-title">{t("updates.fixes.title")}</h2>
          <label className="gfa-checkbox">
            <input
              type="checkbox"
              checked={settings.automatic}
              disabled={busy || !owner}
              onChange={(event) =>
                void saveSettings(
                  { ...settings, automatic: event.target.checked },
                  t(event.target.checked ? "updates.automatic.turnOn" : "updates.automatic.turnOff"),
                )
              }
            />
            {t("updates.automatic.label")}
          </label>
          <p className="gfa-hint">{t(owner ? "updates.automatic.hint" : "updates.automatic.onlyOwners")}</p>
          {available.fixes ? (
            <>
              <p>
                {t(settings.automatic ? "updates.fixes.ready" : "updates.fixes.readyPaused", {
                  version: available.fixes,
                })}
              </p>
              <PluginRanges plugins={loaded.plugins} version={available.fixes} />
              <div>
                <Button variant="primary" disabled={busy || running} onClick={() => void start("fixes")}>
                  {t("updates.fixes.now")}
                </Button>
              </div>
            </>
          ) : (
            <p>{t("updates.fixes.none")}</p>
          )}

          {available.newer && (
            <>
              <h2 className="gfa-section-title">{t("updates.newer.title", { version: available.newer })}</h2>
              <p>
                {t("updates.newer.body")}{" "}
                <a href={RELEASES_URL} target="_blank" rel="noreferrer">
                  {t("updates.newer.whatsNew")}
                </a>
              </p>
              {loaded.theme?.goodfellow && !inRange(available.newer, loaded.theme.goodfellow) && (
                <p className="gfa-notice" role="note">
                  {t("updates.themeRange", {
                    title: loaded.theme.title,
                    range: loaded.theme.goodfellow,
                    version: available.newer,
                  })}
                </p>
              )}
              <PluginRanges plugins={loaded.plugins} version={available.newer} />
              {owner ? (
                <div>
                  <Button disabled={busy || running} onClick={() => void start(available.newer ?? "")}>
                    {t("updates.newer.install", { version: available.newer })}
                  </Button>
                </div>
              ) : (
                <p className="gfa-hint">{t("updates.newer.onlyOwners")}</p>
              )}
            </>
          )}

          {previous && owner && (
            <>
              <h2 className="gfa-section-title">{t("updates.back.title")}</h2>
              <p>{t("updates.back.body", { current, version: previous })}</p>
              <div>
                <Button
                  disabled={busy || running}
                  onClick={() => {
                    if (window.confirm(t("updates.back.confirm", { version: previous }))) {
                      void goBack(previous, settings, current ?? "");
                    }
                  }}
                >
                  {t("updates.back.button", { version: previous })}
                </Button>
              </div>
            </>
          )}

          {settings.skip.length > 0 && (
            <>
              <h2 className="gfa-section-title">{t("updates.skipped.title")}</h2>
              <p>{t("updates.skipped.body")}</p>
              <ul className="gfa-update-skipped">
                {settings.skip.map((version) => (
                  <li key={version} className="gfa-update-skip">
                    <span>{version}</span>
                    {owner && (
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void saveSettings(
                            { ...settings, skip: settings.skip.filter((skipped) => skipped !== version) },
                            t("updates.skipped.allowMessage", { version }),
                          )
                        }
                      >
                        {t("updates.skipped.allow", { version })}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {nightly && setup !== "missing" && setup !== "no-access" && (
        <>
          <h2 className="gfa-section-title">{t("updates.nightly.title")}</h2>
          {nightly.supported ? (
            <>
              <fieldset className="gfa-choice-group">
                <legend className="gfa-label">{t("updates.nightly.body")}</legend>
                {NIGHTLY_MODES.map((mode) => (
                  <label key={mode} className="gfa-checkbox">
                    <input
                      type="radio"
                      name="nightly"
                      checked={nightly.mode === mode}
                      disabled={busy || !owner}
                      onChange={() => void setNightly(mode)}
                    />
                    {t(NIGHTLY_TEXT[mode])}
                  </label>
                ))}
              </fieldset>
              {nightly.mode === "off" && <p className="gfa-notice">{t("updates.nightly.offWarning")}</p>}
              {!owner ? (
                <p className="gfa-hint">{t("updates.nightly.onlyOwners")}</p>
              ) : (
                !nightly.mode && ownerAccess && <p className="gfa-hint">{t("updates.nightly.unknown")}</p>
              )}
            </>
          ) : (
            <p>{t("updates.nightly.old")}</p>
          )}
        </>
      )}

      {updates.rebuild && owner && setup !== "no-access" && (
        <>
          <h2 className="gfa-section-title">{t("updates.rebuild.title")}</h2>
          <p>{t("updates.rebuild.body")}</p>
          <div>
            <Button disabled={busy || running} onClick={() => void rebuild()}>
              {t("updates.rebuild.button")}
            </Button>
          </div>
          {rebuilding && <StatusMessage>{t("updates.rebuild.started")}</StatusMessage>}
        </>
      )}

      {needsToken && (
        <OwnerTokenForm
          onReady={() => {
            setProblem(undefined);
            // What the owner's sign-in can read that this one couldn't, such as when the site rebuilds overnight.
            void load();
          }}
        />
      )}
      {problem !== undefined && !needsToken && (
        <ErrorMessage
          message={t(
            problem instanceof UpdatesError
              ? `updates.error.${problem.problem}`
              : problem instanceof SaveError
                ? "updates.error.save"
                : "updates.error.other",
            { host },
          )}
          error={problem}
        />
      )}
      {started && last?.state !== "running" && <StatusMessage>{t("updates.started")}</StatusMessage>}

      <h2 className="gfa-section-title">{t("updates.last.title")}</h2>
      <LastRun run={last} />
    </>
  );
}

/**
 * What the Updates screen says of the site's last update run: what it did, and, where it did more than move Next.js,
 * a line of its own saying it moved Next.js too.
 */
export function lastRunText(run: UpdateRun, t: Translate, date: string): { message: string; moved?: string } {
  const result = run.result;
  const nextjs = result?.nextjs && !result.nextjs.waits ? result.nextjs : undefined;
  if (run.state === "running") return { message: t("updates.last.running") };
  if (run.state === "updated") {
    const message = result?.to
      ? t(result.rollback ? "updates.last.wentBack" : "updates.last.updated", { date, version: result.to })
      : t("updates.last.updatedSome", { date });
    return { message, ...(nextjs && { moved: t("updates.nextjs.moved", nextjs) }) };
  }
  if (run.state === "up-to-date") {
    // Where it also brought the site's own files up to date, Next.js wasn't all it changed.
    if (nextjs && (result?.files?.length ?? 0) > 0) {
      return { message: t("updates.last.updatedSome", { date }), moved: t("updates.nextjs.moved", nextjs) };
    }
    if (nextjs) return { message: t("updates.last.nextjs", { date, version: nextjs.to }) };
    return { message: t(result?.paused ? "updates.last.paused" : "updates.last.upToDate", { date }) };
  }
  if (run.state === "failed") {
    const why = result?.step && STEP_TEXT[result.step];
    return {
      message: `${t("updates.last.failed", { date })}${why ? ` ${t(why, { version: result?.to ?? result?.from ?? "" })}` : ""}`,
    };
  }
  return { message: t("updates.last.unknown", { date }) };
}

function LastRun({ run }: { run?: UpdateRun }) {
  const t = useStrings();
  const { account } = useAdmin();
  const host = account?.hostName ?? "";
  // Once a run's been seen running here, its outcome is a status message too, so it's said when the run ends; an
  // outcome that was there when the screen opened isn't news, and neither is an older run's, as the last run can be
  // once a rebuild that skipped the update job ends.
  const id = run && (run.detailsUrl ?? run.date ?? "");
  const [watched, setWatched] = useState<string>();
  if (run?.state === "running" && watched !== id) setWatched(id);
  if (!run) return <p>{t("updates.last.none")}</p>;
  const { message, moved } = lastRunText(run, t, formatDate(run.date));
  const result = run.result;
  const kept = result?.kept ?? [];
  const cause = result?.cause;
  const nextjs = run.state === "running" ? undefined : result?.nextjs;
  const announce = watched === id;

  return (
    <div className="gfa-form">
      {announce ? <StatusMessage>{message}</StatusMessage> : <p>{message}</p>}
      {moved && (announce ? <StatusMessage>{moved}</StatusMessage> : <p>{moved}</p>)}
      {nextjs?.waits === "setup" &&
        (announce ? (
          <StatusMessage className="gfa-notice">{t("updates.nextjs.waits", nextjs)}</StatusMessage>
        ) : (
          <p className="gfa-notice" role="note">
            {t("updates.nextjs.waits", nextjs)}
          </p>
        ))}
      {nextjs?.waits === "later" &&
        (announce ? (
          <StatusMessage>{t("updates.nextjs.later", nextjs)}</StatusMessage>
        ) : (
          <p>{t("updates.nextjs.later", nextjs)}</p>
        ))}
      {cause && (
        <details className="gfa-details">
          <summary>{t("details.show")}</summary>
          <pre>{[cause.file, cause.message].filter(Boolean).join("\n")}</pre>
        </details>
      )}
      {kept.length > 0 && (
        <>
          <p className="gfa-hint">{t("updates.kept")}</p>
          <ul>
            {kept.map((file) => (
              <li key={file}>
                <code>{file}</code>
              </li>
            ))}
          </ul>
        </>
      )}
      {run.detailsUrl && (
        <p>
          <a href={run.detailsUrl} target="_blank" rel="noreferrer">
            {t("updates.last.details", { host })}
          </a>
        </p>
      )}
    </div>
  );
}

/** Plugins installed from the admin panel whose range leaves out a release, which the site may not build with. */
function PluginRanges({ plugins, version }: { plugins: InstalledPlugins | undefined; version: string }) {
  const t = useStrings();
  if (!plugins) return null;
  return (
    <>
      {pluginsOutOfRange(plugins, version).map((plugin) => (
        <p key={plugin.name} className="gfa-notice" role="note">
          {t("updates.pluginRange", { title: plugin.title, range: plugin.range, version })}
        </p>
      ))}
    </>
  );
}
