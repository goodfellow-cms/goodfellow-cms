import {
  type FileChange,
  hasTag,
  isCloudflare,
  isStorableAddress,
  MEDIA_DIR,
  mediaDetailsOf,
  mediaStorageFileChange,
  mediaTags,
  type PhotoCredit,
  type PluginTasks,
  type StoredFile,
  storedMediaUrl,
  withStoredFiles,
} from "@goodfellow-cms/core";
import { createContext, type ReactNode, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { useAdmin, useCanChangeSettings, useSiteContent } from "./admin-context.js";
import { announce, StatusMessage } from "./announce.js";
import { withoutMediaDetails } from "./changes.js";
import { useMayChange } from "./limits.js";
import {
  allMedia,
  extensionOf,
  fileName,
  formatSize,
  isStoredMedia,
  MAX_UPLOAD_BYTES,
  MEDIA_URL_PREFIX,
  mediaKind,
  mediaPath,
  mediaUrl,
  mediaUsage,
  uploadName,
} from "./media.js";
import { CropDialog, MediaDetailsDialog, TagFilesDialog, TagFilter } from "./media-details.js";
import { mediaType } from "./media-previews.js";
import { fetchOutside } from "./outside-fetch.js";
import { type PluginMediaClient, type PluginMediaUpload, usePluginMedia } from "./plugin-frames.js";
import { type Failure, PublishFailure } from "./publish-failure.js";
import { useOutsideHost } from "./site-host.js";
import { type StringKey, type Translate, useStrings } from "./strings.js";
import { Button, Dialog, ErrorMessage, Field } from "./ui.js";
import { imageSize, prepareStoredUpload, prepareUpload, UploadError } from "./upload.js";
import { AppLink } from "./use-link.js";

/** A media file's picture: the image itself, or its kind of file for anything else. */
export function MediaThumb({ url, className }: { url: string; className?: string }) {
  const { mediaPreviews } = useAdmin();
  const [src, setSrc] = useState(() => mediaPreviews.resolve(url));
  const tried = useRef(false);
  if (mediaKind(url) !== "image") {
    return (
      <span className={`gfa-media-thumb gfa-media-file ${className ?? ""}`} aria-hidden="true">
        {extensionOf(url).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className={`gfa-media-thumb ${className ?? ""}`}
      src={src}
      alt=""
      loading="lazy"
      onError={() => {
        // The live site doesn't have it yet: show the copy in the repository.
        if (tried.current) return;
        tried.current = true;
        void mediaPreviews.load(url).then((loaded) => loaded && setSrc(loaded));
      }}
    />
  );
}

/** A button that opens the file chooser. */
export function UploadButton({
  label,
  name,
  multiple = true,
  accept,
  disabled,
  variant = "primary",
  onFiles,
}: {
  label: string;
  /** What screen readers call the button where several say `label`, such as "Replace photo.jpg". */
  name?: string;
  multiple?: boolean;
  accept?: string;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant={variant} disabled={disabled} aria-label={name} onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        multiple={multiple}
        accept={accept}
        aria-label={label}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}

const uploadProblems: Record<UploadError["problem"], StringKey> = {
  type: "media.error.type",
  size: "media.error.size",
  unreadable: "media.error.unreadable",
  font: "media.error.font",
  markup: "media.error.markup",
};

export type UploadResult =
  | { ok: true; urls: string[] }
  | {
      ok: false;
      message: string;
      failure?: Failure;
      /** What went wrong, in the storage plugin's own words, behind Details. */
      error?: unknown;
      /** Where the editor fixes it, such as the storage plugin's settings. */
      action?: { href: string; label: string };
    };

/** The plugin keeping the site's media, where the site has one and it's there to ask. */
export function useMediaStorage(): {
  storage: ReturnType<typeof useSiteContent>["content"]["mediaStorage"];
  client?: PluginMediaClient;
} {
  const { content } = useSiteContent();
  const storage = content.mediaStorage;
  const client = usePluginMedia(storage?.plugin);
  return { storage, ...(client && { client }) };
}

/** How many files moving media hands the plugin at once. */
const MOVE_BATCH = 20;

/** Whether the storage plugin can take files now, or why not, with a link to where that's fixed. */
async function storageReady(
  t: Translate,
  client: PluginMediaClient,
  tasks: PluginTasks | undefined,
): Promise<Extract<UploadResult, { ok: false }> | undefined> {
  const { plugin } = client;
  // A plugin with tasks needs the site's setup to run them before it can keep anything.
  if (plugin.tasks?.length && !(await tasks?.supported().catch(() => false))) {
    return { ok: false, message: t("plugins.task.missing") };
  }
  let ready: Awaited<ReturnType<PluginMediaClient["ready"]>>;
  try {
    ready = await client.ready();
  } catch (error) {
    return { ok: false, message: t("media.storage.unavailable", { plugin: plugin.title }), error };
  }
  if (ready.ready) return undefined;
  return {
    ok: false,
    message: t("media.storage.notReady", { plugin: plugin.title, message: ready.message }),
    ...(ready.screen && {
      action: {
        href: `#/settings/plugin/${encodeURIComponent(plugin.id)}/${encodeURIComponent(ready.screen)}`,
        label: t("media.storage.settings", { plugin: plugin.title }),
      },
    }),
  };
}

/** A file's size for content's list of stored media, with a picture's size where it's known. */
function storedFile(size: number, picture: { width?: number; height?: number }): StoredFile {
  return { size, ...(picture.width && picture.height && { width: picture.width, height: picture.height }) };
}

/**
 * Uploads files to the media folder in one publish, and shows them in the
 * admin panel straight away. `replace` overwrites one existing file instead.
 * Where a plugin keeps the site's media, it keeps the files, larger ones
 * too, and the publish lists them in `content/media-storage.json`.
 */
export function useUploadMedia() {
  const t = useStrings();
  const { publish, mediaPreviews, tasks } = useAdmin();
  const { content, media } = useSiteContent();
  const { storage, client } = useMediaStorage();

  const published = async (changes: FileChange[], message: string, urls: string[]): Promise<UploadResult> => {
    const result = await publish(changes, message, { checks: false });
    if (!result.ok) {
      return {
        ok: false,
        message: t(result.reason === "conflict" ? "publish.conflict" : "publish.error"),
        failure: result,
      };
    }
    return { ok: true, urls };
  };

  const toStorage = async (files: File[], replace?: string): Promise<UploadResult> => {
    if (!storage || !client) return { ok: false, message: t("publish.error") };
    const problem = await storageReady(t, client, tasks);
    if (problem) return problem;
    const { plugin } = client;
    const maxBytes = plugin.mediaStorage?.maxBytes ?? MAX_UPLOAD_BYTES;
    const taken = allMedia(content, media).map(fileName);
    const added: Record<string, StoredFile> = {};
    const batch: PluginMediaUpload[] = [];
    for (const file of files) {
      let ready: Awaited<ReturnType<typeof prepareStoredUpload>>;
      try {
        ready = await prepareStoredUpload(file, maxBytes);
      } catch (error) {
        if (error instanceof UploadError && error.problem === "size") {
          return {
            ok: false,
            message: t("media.error.storageSize", {
              name: file.name,
              size: formatSize(maxBytes),
              plugin: plugin.title,
            }),
          };
        }
        const message =
          error instanceof UploadError ? t(uploadProblems[error.problem], { name: error.file }) : String(error);
        return { ok: false, message };
      }
      const url = replace ? mediaUrl(replace) : `${MEDIA_URL_PREFIX}${uploadName(file.name, taken)}`;
      taken.push(fileName(url));
      batch.push({ address: url, type: ready.type, size: ready.blob.size, data: ready.blob });
      added[url] = storedFile(ready.blob.size, ready);
    }
    // All together, since each batch may wait about a minute for one of the plugin's tasks.
    try {
      await client.upload(batch);
    } catch (error) {
      const name = batch.map((file) => fileName(file.address)).join(", ");
      return { ok: false, message: t("media.storage.failed", { name, plugin: plugin.title }), error };
    }
    const urls = Object.keys(added);
    const changes: FileChange[] = [mediaStorageFileChange(withStoredFiles(storage, added))];
    // A file in the site's own files that's replaced is kept by the plugin from now on.
    if (replace && media.includes(replace)) changes.push({ path: replace, delete: true });
    const credits = replace
      ? withoutMediaDetails(mediaDetailsOf(content), [mediaUrl(replace)], { keepTags: true })
      : undefined;
    if (credits) changes.push(credits);
    const names = urls.map(fileName).join(", ");
    return published(
      changes,
      replace ? t("media.replaceMessage", { name: names }) : t("media.uploadMessage", { names }),
      urls,
    );
  };

  return async (files: File[], replace?: string): Promise<UploadResult> => {
    // A replacement is saved under the replaced file's name, so it must be the same kind of file.
    const different = replace && files.find((file) => sameExtension(file.name) !== sameExtension(replace));
    if (replace && different) {
      return { ok: false, message: t("media.replaceKind", { name: different.name, target: fileName(replace) }) };
    }
    if (storage && client && (!replace || isStorableAddress(mediaUrl(replace)))) return toStorage(files, replace);
    const taken = allMedia(content, media).map(fileName);
    const changes: FileChange[] = [];
    const uploads: Array<{ url: string; bytes: Uint8Array }> = [];
    for (const file of files) {
      let prepared: Awaited<ReturnType<typeof prepareUpload>>;
      try {
        prepared = await prepareUpload(file);
      } catch (error) {
        const message =
          error instanceof UploadError ? t(uploadProblems[error.problem], { name: error.file }) : String(error);
        return { ok: false, message };
      }
      const path = replace ?? `${MEDIA_DIR}/${uploadName(file.name, taken)}`;
      taken.push(fileName(path));
      changes.push({ path, bytes: prepared.bytes });
      uploads.push({ url: mediaUrl(path), bytes: prepared.bytes });
    }

    // Shown from memory until the live site has them; harmless if publishing fails.
    for (const upload of uploads) mediaPreviews.remember(upload.url, upload.bytes);
    const names = changes.map((change) => fileName(change.path)).join(", ");
    // A replaced photo's credit was for the photo it replaces.
    const credits = replace
      ? withoutMediaDetails(mediaDetailsOf(content), [mediaUrl(replace)], { keepTags: true })
      : undefined;
    // A stored file replaced without its plugin comes back into the site's own files.
    const unstored =
      replace && storage && isStoredMedia(content, mediaUrl(replace))
        ? mediaStorageFileChange(withStoredFiles(storage, {}, [mediaUrl(replace)]))
        : undefined;
    return published(
      [...changes, ...(credits ? [credits] : []), ...(unstored ? [unstored] : [])],
      replace ? t("media.replaceMessage", { name: names }) : t("media.uploadMessage", { names }),
      uploads.map((upload) => upload.url),
    );
  };
}

function DeleteMediaDialog({ urls, onClose }: { urls: string[]; onClose: (deleted?: boolean) => void }) {
  const t = useStrings();
  const { publish, versions } = useAdmin();
  const { content } = useSiteContent();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [first] = urls;
  const name = first ? fileName(first) : "";
  const places = {
    header: t("layout.header"),
    footer: t("layout.footer"),
    settings: t("nav.settings"),
    css: t("settings.tab.css"),
    menus: t("settings.tab.menus"),
    code: t("settings.tab.code"),
    redirects: t("settings.tab.redirects"),
  };
  const used = urls
    .map((url) => ({ url, places: mediaUsage(content, url, places) }))
    .filter((use) => use.places.length > 0);

  const { storage, client } = useMediaStorage();
  const owner = useCanChangeSettings();
  const canRestore = Boolean(versions) && owner && !(storage && first && isStoredMedia(content, first));

  const onDelete = async () => {
    const stored = storage ? urls.filter((url) => isStoredMedia(content, url)) : [];
    const paths = urls.filter((url) => !stored.includes(url)).flatMap((url) => mediaPath(url) ?? []);
    setBusy(true);
    const details = withoutMediaDetails(mediaDetailsOf(content), urls);
    const result = await publish(
      [
        ...paths.map((path) => ({ path, delete: true as const })),
        ...(storage && stored.length > 0 ? [mediaStorageFileChange(withStoredFiles(storage, {}, stored))] : []),
        ...(details ? [details] : []),
      ],
      urls.length === 1
        ? t("media.deleteMessage", { name })
        : t("media.deleteManyMessage", { count: String(urls.length) }),
    );
    setBusy(false);
    if (!result.ok) return setFailure(result);
    // Once the site no longer lists them, the plugin removes the files in the background; one left behind does no harm.
    if (stored.length > 0) void client?.remove(stored).catch(() => {});
    onClose(true);
  };

  return (
    <Dialog
      title={
        urls.length === 1
          ? t("media.deleteTitle", { name })
          : t("media.deleteManyTitle", { count: String(urls.length) })
      }
      onClose={() => onClose()}
    >
      <p>
        {urls.length === 1
          ? t(canRestore ? "media.deleteBodyWithHistory" : "media.deleteBody", { name })
          : t("media.deleteManyBody", { count: String(urls.length) })}
      </p>
      {urls.length === 1 ? (
        <p>{used[0] ? t("media.deleteUsed", { places: used[0].places.join(", ") }) : t("media.notUsed")}</p>
      ) : used.length > 0 ? (
        <>
          <p>{t("media.deleteManyUsed")}</p>
          <ul>
            {used.map((use) => (
              <li key={use.url}>{t("media.usedIn", { name: fileName(use.url), places: use.places.join(", ") })}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>{t("media.noneUsed")}</p>
      )}
      <PublishFailure failure={failure} />
      <div className="gfa-dialog-actions">
        <Button onClick={() => onClose()}>{t("action.cancel")}</Button>
        <Button variant="danger" disabled={busy} onClick={() => void onDelete()}>
          {busy ? t("publish.publishing") : t("media.delete")}
        </Button>
      </div>
    </Dialog>
  );
}

/** Who made a photo and its license, which pages that use it show. */
function MediaCredit({ credit }: { credit: PhotoCredit }) {
  const t = useStrings();
  const text = [credit.creator, credit.license].filter(Boolean).join(" · ");
  return (
    <span className="gfa-media-credit" title={[credit.title, credit.source].filter(Boolean).join(" · ")}>
      {credit.sourceUrl ? (
        <a href={credit.sourceUrl} target="_blank" rel="noreferrer">
          {t("media.credit", { credit: text })}
        </a>
      ) : (
        t("media.credit", { credit: text })
      )}
    </span>
  );
}

/** Lets files be dropped onto an area to upload them. */
function DropZone({ onFiles, children }: { onFiles: (files: File[]) => void; children: ReactNode }) {
  const t = useStrings();
  const [over, setOver] = useState(false);
  return (
    <section
      className={`gfa-dropzone${over ? " gfa-dropzone-over" : ""}`}
      aria-label={t("media.drop")}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const files = [...event.dataTransfer.files];
        if (files.length > 0) onFiles(files);
      }}
    >
      {children}
      {over && <p className="gfa-dropzone-hint">{t("media.drop")}</p>}
    </section>
  );
}

type Status =
  | { type: "idle" | "done" }
  | { type: "uploading"; plugin?: string }
  | { type: "failed"; message: string; failure?: Failure; error?: unknown; action?: { href: string; label: string } };

function UploadStatus({ status }: { status: Status }) {
  const t = useStrings();
  if (status.type === "uploading") {
    return (
      <StatusMessage className="gfa-notice">
        {status.plugin ? t("media.storage.uploading", { plugin: status.plugin }) : t("media.uploading")}
      </StatusMessage>
    );
  }
  if (status.type === "done") {
    return (
      <StatusMessage className="gfa-notice gfa-notice-success">
        {t("media.uploaded")}
      </StatusMessage>
    );
  }
  if (status.type === "failed") {
    if (status.failure) return <PublishFailure failure={status.failure} />;
    return (
      <ErrorMessage
        message={status.message}
        error={status.error}
        action={status.action && <AppLink href={status.action.href}>{status.action.label}</AppLink>}
      />
    );
  }
  return null;
}

function useUploads() {
  const upload = useUploadMedia();
  const { storage, client } = useMediaStorage();
  const [status, setStatus] = useState<StatusMessage>({ type: "idle" });
  const run = async (files: File[], replace?: string) => {
    // A plugin's task takes about a minute, which the notice says.
    const waits = storage && client?.plugin.tasks?.length && (!replace || isStorableAddress(mediaUrl(replace)));
    setStatus({ type: "uploading", ...(waits && { plugin: client.plugin.title }) });
    const result = await upload(files, replace);
    setStatus(result.ok ? { type: "done" } : { type: "failed", ...result });
    return result;
  };
  return { status, run };
}

/** Moves the site's own media files to the plugin that keeps media, in one publish once each is kept. */
function MoveToStorageDialog({
  client,
  paths,
  onClose,
}: {
  client: PluginMediaClient;
  paths: string[];
  onClose: (done?: string) => void;
}) {
  const t = useStrings();
  const { publish, readBytes, tasks } = useAdmin();
  const { storage } = useMediaStorage();
  const [progress, setProgress] = useState<{ done: number } | undefined>();
  const [problem, setProblem] = useState<Extract<UploadResult, { ok: false }>>();
  const [failure, setFailure] = useState<Failure>(null);
  const plugin = client.plugin.title;

  const move = async () => {
    if (!storage) return;
    setProblem(undefined);
    setFailure(null);
    const unready = await storageReady(t, client, tasks);
    if (unready) return setProblem(unready);
    setProgress({ done: 0 });
    const added: Record<string, StoredFile> = {};
    let failed: Extract<UploadResult, { ok: false }> | undefined;
    // In batches, each waiting for the plugin once, so moving many files doesn't hold them all in memory.
    for (let start = 0; start < paths.length && !failed; start += MOVE_BATCH) {
      const batch: PluginMediaUpload[] = [];
      const sizes: Record<string, StoredFile> = {};
      try {
        for (const path of paths.slice(start, start + MOVE_BATCH)) {
          const url = mediaUrl(path);
          const bytes = await readBytes(path);
          if (!bytes) continue;
          const blob = new Blob([new Uint8Array(bytes)], { type: mediaType(path) });
          batch.push({ address: url, type: blob.type, size: blob.size, data: blob });
          sizes[url] = storedFile(blob.size, (await imageSize(blob, path)) ?? {});
        }
        if (batch.length > 0) await client.upload(batch);
        Object.assign(added, sizes);
      } catch (error) {
        const name = batch.map((file) => fileName(file.address)).join(", ");
        failed = { ok: false, message: t("media.storage.failed", { name, plugin }), error };
      }
      setProgress({ done: Math.min(start + MOVE_BATCH, paths.length) });
    }
    const moved = Object.keys(added);
    if (moved.length === 0) {
      setProgress(undefined);
      return setProblem(failed ?? { ok: false, message: t("media.move.nothing") });
    }
    const result = await publish(
      [
        mediaStorageFileChange(withStoredFiles(storage, added)),
        ...moved.flatMap((url) => {
          const path = mediaPath(url);
          return path ? [{ path, delete: true as const }] : [];
        }),
      ],
      t("media.move.message", { plugin }),
      { checks: false },
    );
    setProgress(undefined);
    if (!result.ok) return setFailure(result);
    if (failed)
      return setProblem({
        ...failed,
        message: `${t("media.move.some", { count: String(moved.length), plugin })} ${failed.message}`,
      });
    onClose(t("media.move.done", { count: String(moved.length), plugin }));
  };

  return (
    <Dialog title={t("media.move.title", { plugin })} onClose={() => onClose()}>
      <p>{t("media.move.body", { plugin })}</p>
      {progress && (
        <StatusMessage className="gfa-notice">
          {t("media.move.moving", { done: String(progress.done), total: String(paths.length) })}
          {client.plugin.tasks?.length ? ` ${t("media.storage.wait")}` : ""}
        </StatusMessage>
      )}
      {problem && (
        <ErrorMessage
          message={problem.message}
          error={problem.error}
          action={problem.action && <AppLink href={problem.action.href}>{problem.action.label}</AppLink>}
        />
      )}
      <PublishFailure failure={failure} />
      <div className="gfa-dialog-actions">
        <Button onClick={() => onClose()}>{t("action.cancel")}</Button>
        <Button variant="primary" disabled={progress !== undefined} onClick={() => void move()}>
          {progress ? t("media.move.busy") : t("media.move.button", { count: String(paths.length), plugin })}
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * Copies the files a plugin keeps back into the site's own files, from their
 * public addresses, up to the site's own 25 MB each, which needs no plugin.
 * Once none are left, the site stops keeping media outside its files.
 */
function MoveBackDialog({ plugin, onClose }: { plugin: string; onClose: (done?: string) => void }) {
  const t = useStrings();
  const { publish } = useAdmin();
  const { content } = useSiteContent();
  const { storage, client } = useMediaStorage();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; error?: unknown }>();
  const [failure, setFailure] = useState<Failure>(null);
  const files = Object.entries(storage?.files ?? {});
  const large = files.filter(([, file]) => file.size > MAX_UPLOAD_BYTES).map(([url]) => fileName(url));

  const moveBack = async () => {
    if (!storage) return;
    setBusy(true);
    setProblem(undefined);
    setFailure(null);
    const changes: FileChange[] = [];
    const moved: string[] = [];
    for (const [url, file] of files) {
      const path = mediaPath(url);
      const from = storedMediaUrl(storage, url);
      if (!path || !from || file.size > MAX_UPLOAD_BYTES) continue;
      try {
        const response = await fetchOutside(from, { cache: "no-store" });
        if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        // The storage's list says how large each file is, but only what came back counts.
        if (bytes.length > MAX_UPLOAD_BYTES) throw new Error(t("media.error.size", { name: fileName(url) }));
        changes.push({ path, bytes });
        moved.push(url);
      } catch (error) {
        setBusy(false);
        return setProblem({ message: t("media.back.failed", { name: fileName(url), plugin }), error });
      }
    }
    const left = withStoredFiles(storage, {}, moved);
    changes.push(mediaStorageFileChange(Object.keys(left.files).length > 0 ? left : undefined));
    const result = await publish(changes, t("media.back.message", { plugin }), { checks: false });
    setBusy(false);
    if (!result.ok) return setFailure(result);
    // The site no longer lists them, so the plugin removes its copies in the background; ones left behind do no harm.
    if (moved.length > 0) void client?.remove(moved).catch(() => {});
    onClose(t("media.back.done", { count: String(moved.length), plugin }));
  };

  return (
    <Dialog title={t("media.back.title", { plugin })} onClose={() => onClose()}>
      <p>{files.length > 0 ? t("media.back.body", { plugin }) : t("media.back.empty", { plugin })}</p>
      {large.length > 0 && <p>{t("media.back.large", { names: large.join(", "), plugin })}</p>}
      {content.mediaStorage && problem && <ErrorMessage message={problem.message} error={problem.error} />}
      <PublishFailure failure={failure} />
      <div className="gfa-dialog-actions">
        <Button onClick={() => onClose()}>{t("action.cancel")}</Button>
        <Button variant="primary" disabled={busy} onClick={() => void moveBack()}>
          {busy ? t("media.move.busy") : t("media.back.button")}
        </Button>
      </div>
    </Dialog>
  );
}

/** Where a plugin keeps the site's media: what it keeps, and moving the site's own files there or back. */
function StorageSection({ onDone }: { onDone: (message: string) => void }) {
  const t = useStrings();
  const { content, media } = useSiteContent();
  const { storage, client } = useMediaStorage();
  const [moving, setMoving] = useState<"to" | "back">();
  if (!storage) return null;
  const plugin = client?.plugin.title ?? storage.plugin;
  const count = String(Object.keys(storage.files).length);
  // Files whose addresses builds can't find in content stay in the site's own files.
  const movable = media.filter((path) => isStorableAddress(mediaUrl(path)) && !isStoredMedia(content, mediaUrl(path)));
  const close = (message?: string) => {
    setMoving(undefined);
    if (message) onDone(message);
  };
  return (
    <section className="gfa-media-storage" aria-label={t("media.storage.title")}>
      <p className="gfa-notice" role="note">
        {client ? t("media.storage.intro", { plugin, count }) : t("media.storage.missing", { plugin, count })}
      </p>
      <div className="gfa-dialog-actions">
        {client && movable.length > 0 && (
          <Button variant="primary" onClick={() => setMoving("to")}>
            {t("media.move.button", { count: String(movable.length), plugin })}
          </Button>
        )}
        <Button variant="ghost" onClick={() => setMoving("back")}>
          {t("media.back.button")}
        </Button>
      </div>
      {moving === "to" && client && <MoveToStorageDialog client={client} paths={movable} onClose={close} />}
      {moving === "back" && <MoveBackDialog plugin={plugin} onClose={close} />}
    </section>
  );
}

/** A file's extension as names are saved: lowercase, with `.jpeg` as `.jpg`. */
function sameExtension(name: string): string {
  return extensionOf(name).replace(/^jpeg$/, "jpg");
}

/** What the file chooser offers when replacing a file: files of its kind. */
function replacementAccept(url: string): string {
  const extension = sameExtension(url);
  return extension === "jpg" ? ".jpg,.jpeg" : `.${extension}`;
}

/** Every uploaded image and file, with buttons to upload, replace, and delete them. */
/** Cloudflare's terms for its CDN, which limit serving video on its free plans. */
const CLOUDFLARE_TERMS = "https://www.cloudflare.com/service-specific-terms-application-services/";

/** Whether a file is one a search finds: by its name, an image's description, or its tags. */
function matchesMedia(
  content: { descriptions?: Record<string, { text: string }>; mediaTags?: Record<string, string[]> },
  url: string,
  query: string,
): boolean {
  const words = query.trim().toLowerCase();
  if (!words) return true;
  return (
    fileName(url).toLowerCase().includes(words) ||
    (content.descriptions?.[url]?.text.toLowerCase().includes(words) ?? false) ||
    (content.mediaTags?.[url]?.some((own) => own.toLowerCase().includes(words)) ?? false)
  );
}

export function MediaScreen() {
  const t = useStrings();
  const { content, media: own } = useSiteContent();
  // The site's own fonts are managed under Colors & fonts, with the theme that names them.
  const media = useMemo(() => allMedia(content, own).filter((path) => mediaKind(path) !== "font"), [content, own]);
  const { status, run } = useUploads();
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const [detailing, setDetailing] = useState<string | null>(null);
  const [cropping, setCropping] = useState<string | null>(null);
  const [tagging, setTagging] = useState<string[] | null>(null);
  const [tag, setTag] = useState<string>();
  const tags = useMemo(() => mediaTags(content.mediaTags), [content.mediaTags]);
  // Files chosen to delete together, while choosing.
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // What moving media to its storage, or back, did: shown here, since moving back can end the storage section.
  const [moved, setMoved] = useState<string>();
  const searchId = useId();
  const mayChange = useMayChange({ kind: "media" });

  // A file dropped beside the drop area would otherwise open in place of the admin panel.
  useEffect(() => {
    const stop = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);
  // Cloudflare's free plans limit serving video, so sites it builds are told where else to put theirs.
  const outside = useOutsideHost();
  const cloudflareVideos = isCloudflare(outside) && media.some((path) => mediaKind(mediaUrl(path)) === "video");
  // Found by name, by what an image's description says, or by its tags, and narrowed to a tag.
  const urls = useMemo(
    () =>
      media
        .map(mediaUrl)
        .filter((url) => matchesMedia(content, url, query) && (!tag || hasTag(content.mediaTags?.[url], tag)))
        .sort((a, b) => fileName(a).localeCompare(fileName(b))),
    [media, query, tag, content],
  );
  const toggle = (url: string) => {
    if (!selected) return;
    const next = new Set(selected);
    if (next.has(url)) next.delete(url);
    else next.add(url);
    setSelected(next);
  };

  return (
    <div className="gfa-screen gfa-screen-wide">
      <div className="gfa-screen-header">
        <h1>{t("media.title")}</h1>
        {mayChange && (
          <div className="gfa-header-actions">
            {media.length > 0 && !selected && (
              <Button variant="secondary" onClick={() => setSelected(new Set())}>
                {t("media.select")}
              </Button>
            )}
            <UploadButton
              label={t("media.upload")}
              disabled={status.type === "uploading"}
              onFiles={(files) => void run(files)}
            />
          </div>
        )}
      </div>
      <p className="gfa-hint">{t("media.intro")}</p>
      {!mayChange && (
        <p className="gfa-notice" role="note">
          {t("limits.mediaReadOnly")}
        </p>
      )}
      {cloudflareVideos && (
        <p className="gfa-notice" role="note">
          {t("media.cloudflareVideo")}{" "}
          <a href={CLOUDFLARE_TERMS} target="_blank" rel="noreferrer">
            {t("media.cloudflareVideoTerms")}
          </a>
        </p>
      )}
      {mayChange && <StorageSection onDone={setMoved} />}
      {moved && (
        <StatusMessage className="gfa-notice gfa-notice-success">
          {moved}
        </StatusMessage>
      )}
      <UploadStatus status={status} />

      {media.length > 0 && (
        <div className="gfa-field gfa-media-search">
          <label htmlFor={searchId} className="gfa-label">
            {t("media.search")}
          </label>
          <input
            id={searchId}
            className="gfa-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}

      <TagFilter tags={tags} chosen={tag} onChoose={setTag} />

      {selected && (
        <section className="gfa-media-selection" aria-label={t("media.selection")}>
          <span>{t("media.selected", { count: String(selected.size) })}</span>
          <Button variant="ghost" onClick={() => setSelected(new Set([...selected, ...urls]))}>
            {t("media.selectShown")}
          </Button>
          <Button variant="ghost" disabled={selected.size === 0} onClick={() => setTagging([...selected])}>
            {t("media.tagSelected", { count: String(selected.size) })}
          </Button>
          <Button variant="danger" disabled={selected.size === 0} onClick={() => setDeleting([...selected])}>
            {t("media.deleteSelected", { count: String(selected.size) })}
          </Button>
          <Button variant="secondary" onClick={() => setSelected(null)}>
            {t("media.selectDone")}
          </Button>
        </section>
      )}

      <DropZone onFiles={(files) => void (mayChange && run(files))}>
        {media.length === 0 ? (
          <p>{t("media.empty")}</p>
        ) : urls.length === 0 ? (
          <p>{t("media.noMatches")}</p>
        ) : (
          <ul className="gfa-media-grid">
            {urls.map((url) => (
              <li key={url} className={`gfa-media-card${selected?.has(url) ? " gfa-media-card-selected" : ""}`}>
                {selected && (
                  <input
                    type="checkbox"
                    className="gfa-media-check"
                    aria-label={t("media.selectFile", { name: fileName(url) })}
                    checked={selected.has(url)}
                    onChange={() => toggle(url)}
                  />
                )}
                <MediaThumb url={url} />
                <span className="gfa-media-name" title={url}>
                  {fileName(url)}
                </span>
                {mediaKind(url) === "image" &&
                  (content.descriptions?.[url] ? (
                    <span className="gfa-media-description">{content.descriptions[url].text}</span>
                  ) : (
                    <span className="gfa-hint gfa-media-description">{t("media.noDescription")}</span>
                  ))}
                {(content.mediaTags?.[url]?.length ?? 0) > 0 && (
                  <span className="gfa-media-tags">{content.mediaTags?.[url]?.join(" · ")}</span>
                )}
                {content.credits?.[url] && <MediaCredit credit={content.credits[url]} />}
                {isStoredMedia(content, url) && (
                  <span className="gfa-badge">{t("media.stored", { plugin: content.mediaStorage?.plugin ?? "" })}</span>
                )}
                <div className="gfa-media-actions" hidden={Boolean(selected)}>
                  {/* Each card's buttons say which file they're for, since every card has the same ones. */}
                  <Button
                    variant="ghost"
                    aria-label={copied === url ? undefined : t("media.copyFile", { name: fileName(url) })}
                    onClick={() =>
                      void navigator.clipboard?.writeText(url).then(
                        () => {
                          setCopied(url);
                          announce(t("media.copiedAnnounced", { name: fileName(url) }));
                        },
                        () => setCopied(null),
                      )
                    }
                  >
                    {copied === url ? t("media.copied") : t("media.copy")}
                  </Button>
                  {mayChange && (
                    <>
                      <UploadButton
                        label={t("media.replace")}
                        name={t("media.replaceFile", { name: fileName(url) })}
                        variant="secondary"
                        multiple={false}
                        accept={replacementAccept(url)}
                        disabled={status.type === "uploading"}
                        onFiles={(files) => void run(files.slice(0, 1), mediaPath(url))}
                      />
                      <Button
                        variant="ghost"
                        aria-label={t("media.detailsFile", { name: fileName(url) })}
                        onClick={() => setDetailing(url)}
                      >
                        {t("media.details")}
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={t("media.deleteFile", { name: fileName(url) })}
                        onClick={() => setDeleting([url])}
                      >
                        {t("media.delete")}
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DropZone>

      {deleting && (
        <DeleteMediaDialog
          urls={deleting}
          onClose={(deleted) => {
            setDeleting(null);
            if (deleted) setSelected(null);
          }}
        />
      )}
      {detailing && (
        <MediaDetailsDialog
          url={detailing}
          onClose={() => setDetailing(null)}
          onCrop={(url) => {
            setDetailing(null);
            setCropping(url);
          }}
        />
      )}
      {cropping && (
        <CropDialog
          url={cropping}
          onClose={(saved) => {
            setCropping(null);
            if (saved) setMoved(t("media.cropSaved", { name: fileName(saved) }));
          }}
        />
      )}
      {tagging && (
        <TagFilesDialog
          urls={tagging}
          onClose={(done) => {
            setTagging(null);
            if (done) setSelected(null);
          }}
        />
      )}
    </div>
  );
}

export type MediaFieldKind = "image" | "video" | "audio" | "file";

const PICKER_TITLES: Record<MediaFieldKind, StringKey> = {
  image: "media.pickerTitle",
  video: "media.pickerTitleVideo",
  audio: "media.pickerTitleAudio",
  file: "media.pickerTitleFile",
};

const CHOOSE_LABELS: Record<MediaFieldKind, StringKey> = {
  image: "media.choose",
  video: "media.chooseVideo",
  audio: "media.chooseAudio",
  file: "media.chooseFile",
};

const ACCEPT: Record<MediaFieldKind, string | undefined> = {
  image: "image/*",
  video: "video/mp4,video/webm",
  audio: "audio/mpeg,audio/mp4,.mp3,.m4a",
  file: undefined,
};

/** Picks a file from the media library, or uploads a new one, for a field. */
export function MediaPickerDialog({
  kind,
  onSelect,
  onClose,
}: {
  kind: MediaFieldKind;
  onSelect: (url: string) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const { content, media: own } = useSiteContent();
  const media = allMedia(content, own).filter((path) => mediaKind(path) !== "font");
  const { status, run } = useUploads();
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string>();
  const ofKind = media.map(mediaUrl).filter((url) => kind === "file" || mediaKind(url) === kind);
  const tags = mediaTags(Object.fromEntries(ofKind.map((url) => [url, content.mediaTags?.[url] ?? []])));
  const urls = ofKind
    .filter((url) => matchesMedia(content, url, query) && (!tag || hasTag(content.mediaTags?.[url], tag)))
    .sort((a, b) => fileName(a).localeCompare(fileName(b)));
  const searchId = useId();

  return (
    <Dialog title={t(PICKER_TITLES[kind])} onClose={onClose}>
      <div className="gfa-form">
        <div>
          <UploadButton
            label={t("media.upload")}
            multiple={false}
            accept={ACCEPT[kind]}
            disabled={status.type === "uploading"}
            onFiles={async (files) => {
              const result = await run(files.slice(0, 1));
              const [url] = result.ok ? result.urls : [];
              if (url) {
                onSelect(url);
                onClose();
              }
            }}
          />
        </div>
        <UploadStatus status={status} />
        {ofKind.length > 0 && (
          <div className="gfa-field gfa-media-search">
            <label htmlFor={searchId} className="gfa-label">
              {t("media.search")}
            </label>
            <input
              id={searchId}
              className="gfa-input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        )}
        <TagFilter tags={tags} chosen={tag} onChoose={setTag} />
        {ofKind.length === 0 ? (
          <p className="gfa-hint">{t("media.pickerEmpty")}</p>
        ) : urls.length === 0 ? (
          <p className="gfa-hint">{t("media.noMatches")}</p>
        ) : (
          <ul className="gfa-media-grid gfa-media-picker">
            {urls.map((url) => (
              <li key={url}>
                <button
                  type="button"
                  className="gfa-media-card gfa-media-pick"
                  onClick={() => {
                    onSelect(url);
                    onClose();
                  }}
                >
                  <MediaThumb url={url} />
                  <span className="gfa-media-name">{fileName(url)}</span>
                  {content.descriptions?.[url] && (
                    <span className="gfa-media-description">{content.descriptions[url].text}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="gfa-dialog-actions">
          <Button onClick={onClose}>{t("action.cancel")}</Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Where choosing a file happens, where it isn't here: in the site's frames,
 * the media library opens in the admin panel's own page, which can upload.
 */
export const MediaChoiceContext = createContext<
  ((kind: MediaFieldKind, value: string) => Promise<string | null>) | undefined
>(undefined);

/** The picture of the chosen file and a button to choose another, shown with a field that holds a media address. */
export function MediaChooser({
  value,
  kind,
  onChange,
}: {
  value: string;
  kind: MediaFieldKind;
  onChange: (url: string) => void;
}) {
  const t = useStrings();
  const [open, setOpen] = useState(false);
  const chooseElsewhere = useContext(MediaChoiceContext);
  const choose = () => {
    if (!chooseElsewhere) setOpen(true);
    else void chooseElsewhere(kind, value).then((url) => url !== null && onChange(url));
  };
  return (
    <div className="gfa-media-chooser">
      {value && <MediaThumb key={value} url={value} className="gfa-media-chosen" />}
      <div className="gfa-media-chooser-actions">
        <Button onClick={choose}>{t(CHOOSE_LABELS[kind])}</Button>
        {value && (
          <Button variant="ghost" onClick={() => onChange("")}>
            {t("media.clear")}
          </Button>
        )}
      </div>
      {open && <MediaPickerDialog kind={kind} onSelect={onChange} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** A text field for a media address, with the media chooser below it. For the admin panel's own forms. */
export function MediaField({
  label,
  hint,
  error,
  value,
  kind = "image",
  onChange,
}: {
  label: string;
  hint?: string;
  error?: string;
  value: string;
  kind?: MediaFieldKind;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(props) => (
        <div className="gfa-media-field">
          <input {...props} className="gfa-input" value={value} onChange={(event) => onChange(event.target.value)} />
          <MediaChooser value={value} kind={kind} onChange={onChange} />
        </div>
      )}
    </Field>
  );
}
