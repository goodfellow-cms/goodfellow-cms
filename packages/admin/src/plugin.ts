/**
 * A plugin's admin frame: runs the plugin's admin module, sandboxed away from
 * the admin panel's own page, and answers for it. Builds bundle each plugin's
 * admin module with this into a page of its own (`pluginFrameEntry()` in
 * `@goodfellow-cms/core`), whose Content Security Policy reaches only the
 * addresses the plugin declared.
 */
import {
  MEDIA_DIR,
  type MediaStorage,
  type PluginAdmin,
  type PluginAdminApi,
  type PluginEditorControls,
  type PluginEditorData,
  type PluginEditorSession,
  type PluginEditorStyles,
  type PluginFileChange,
} from "@goodfellow-cms/core";
import { installCustomFonts } from "./custom-font-faces.js";
import { type Channel, CONNECT_MESSAGE, createChannel, readyMessage } from "./frame/channel.js";
import {
  PLUGIN_READY_MESSAGE,
  type PluginFrameEditorOpened,
  type PluginFrameInit,
  type PluginFrameMediaFile,
} from "./frame/plugin-protocol.js";
import { mediaUrl } from "./media.js";
import { createMediaPreviews, showMediaInPreview } from "./media-previews.js";

/** Shows the admin panel's light or dark choice, as the admin panel's stylesheet reads it. */
function applyTheme(choice: PluginFrameInit["theme"]) {
  const root = document.documentElement;
  if (choice === "system") delete root.dataset.gfaTheme;
  else root.dataset.gfaTheme = choice;
}

function adminApi(channel: Channel, init: PluginFrameInit): PluginAdminApi {
  return {
    plugin: init.plugin,
    siteUrl: init.siteUrl,
    read: (paths) => channel.call("read", { paths }),
    readBytes: (path) => channel.call("readBytes", { path }),
    list: (folder) => channel.call("list", { folder }),
    publish: (changes: PluginFileChange[], message) => channel.call("publish", { changes, message }),
    server: (path, request = {}) => channel.call("server", { path, ...request }),
    navigate: (href) => {
      void channel.call("navigate", href).catch(() => {});
    },
    task: (id, input) => channel.call("task", { id, input: input ?? null }),
    secretsHelp: () => channel.call("secrets.help"),
    openSecretsLink: (url) => {
      void channel.call("secrets.open", { url }).catch(() => {});
    },
  };
}

/**
 * Shows the site's media in an editor's frame as Puck's frame does: `/media/…`
 * addresses from the site's folder, from memory for uploads the live site
 * doesn't have yet (which the page sends, or reads from the repository when
 * an image doesn't load), or from the storage a plugin keeps them in. Text
 * edited in place keeps its addresses, since editors read its HTML back into
 * content.
 */
function showEditorMedia(channel: Channel, init: PluginFrameInit): () => void {
  let storage: MediaStorage | undefined = init.mediaStorage;
  const previews = createMediaPreviews(
    {
      readBytes: async (path) => {
        if (!path.startsWith(`${MEDIA_DIR}/`)) return undefined;
        return (await channel.call("media.bytes", mediaUrl(path))) ?? undefined;
      },
    },
    init.siteUrl,
    () => storage,
  );
  channel.handle("media.remember", (file: { url: string; bytes: Uint8Array }) => {
    if (typeof file?.url === "string" && file.bytes instanceof Uint8Array) previews.remember(file.url, file.bytes);
  });
  channel.handle("media.storage", (given: MediaStorage | null) => {
    storage = given ?? undefined;
  });
  return showMediaInPreview(document, previews, { keep: '[contenteditable]:not([contenteditable="false"])' });
}

/** Opens an editor plugin's editor in the frame, giving the admin panel's page what it can do. */
async function openEditor(
  admin: PluginAdmin,
  channel: Channel,
  init: PluginFrameInit,
  element: HTMLElement,
  api: PluginAdminApi,
): Promise<{ opened: PluginFrameEditorOpened; controls: PluginEditorControls; latest: () => PluginEditorData }> {
  const open = init.editor;
  if (!admin.editor || !open) throw new Error(`${init.plugin.title} has no page editor.`);
  let latest = open.data;
  const session: PluginEditorSession = {
    ...open,
    change: (data, state) => {
      latest = data;
      void channel.call("editor.change", { data, ...(state && { state }) }).catch(() => {});
    },
    chooseMedia: (kind, value) => channel.call("media.choose", { kind, value: value ?? "" }),
    sharePreview: (root) => channel.call("editor.sharePreview", { root }),
    draw: (block) => channel.call("editor.draw", { block }),
    fields: (block) => channel.call("editor.fields", { block }),
    styles: async () => {
      const styles = (await channel.call("editor.styles")) as PluginEditorStyles;
      // The site's own fonts, from their bytes, which the frame can't load from the site.
      installCustomFonts(
        document,
        styles.customFonts ?? [],
        async (url) => ((await channel.call("media.bytes", url)) as Uint8Array | null) ?? undefined,
      );
      return styles;
    },
    showsMedia: true,
  };
  // The editor fills the frame, which the admin panel's page sizes.
  document.documentElement.classList.add("gfa-plugin-editor");
  const stopShowingMedia = showEditorMedia(channel, init);
  const controls = (await admin.editor.mount(element, session, api)) ?? {};
  window.addEventListener("pagehide", () => {
    controls.destroy?.();
    stopShowingMedia();
  });
  return {
    opened: { set: typeof controls.set === "function", undo: Boolean(controls.undo && controls.redo) },
    controls,
    latest: () => latest,
  };
}

/** Starts a plugin's admin frame with its admin module's default export. */
export function mountPluginFrame(admin: PluginAdmin): void {
  document.documentElement.classList.add("gfa-plugin");
  const element = document.getElementById("goodfellow-plugin") ?? document.body;
  let connected = false;
  const onMessage = (event: MessageEvent) => {
    const port = event.ports[0];
    if (connected || event.source !== window.parent || !port) return;
    if ((event.data as { type?: unknown } | null)?.type !== CONNECT_MESSAGE) return;
    connected = true;
    window.removeEventListener("message", onMessage);
    const channel = createChannel(port);
    let api: PluginAdminApi | undefined;
    let init: PluginFrameInit | undefined;
    let editor: Awaited<ReturnType<typeof openEditor>> | undefined;
    channel.handle("init", async (given: PluginFrameInit) => {
      init = given;
      applyTheme(given.theme);
      api = adminApi(channel, given);
      if (given.mode === "editor") {
        editor = await openEditor(admin, channel, given, element, api);
        return editor.opened;
      }
      if (given.mode !== "screen") return;
      const mount =
        given.screen && admin.screens && Object.hasOwn(admin.screens, given.screen) && admin.screens[given.screen];
      if (!mount) throw new Error(`${given.plugin.title} has no screen called "${given.screen}".`);
      // The page sizes the frame to what the screen draws, as it changes.
      const body = document.body;
      let reported = 0;
      new ResizeObserver(() => {
        const height = Math.ceil(body.getBoundingClientRect().height);
        if (height === reported) return;
        reported = height;
        void channel.call("resize", { height }).catch(() => {});
      }).observe(body);
      const cleanup = await mount(element, api);
      if (typeof cleanup === "function") window.addEventListener("pagehide", () => cleanup());
    });
    channel.handle("theme", (choice: PluginFrameInit["theme"]) => applyTheme(choice));
    channel.handle("call", ({ method, args }: { method: string; args: unknown[] }) => {
      const service = admin.services && Object.hasOwn(admin.services, method) && admin.services[method];
      if (!service || !api) throw new Error(`No such service: ${method}`);
      return service(Array.isArray(args) ? args : [], api);
    });
    const media = () => {
      if (!admin.media || !api) throw new Error(`${init?.plugin.title ?? "This plugin"} doesn't keep media.`);
      return { storage: admin.media, api };
    };
    channel.handle("media.ready", () => {
      const { storage, api } = media();
      return storage.ready(api);
    });
    channel.handle("media.upload", ({ files }: { files: PluginFrameMediaFile[] }) => {
      const { storage, api } = media();
      return storage.upload(files, api);
    });
    channel.handle("media.remove", ({ addresses }: { addresses: string[] }) => {
      const { storage, api } = media();
      return storage.remove(addresses, api);
    });
    const opened = () => {
      if (!editor) throw new Error(`${init?.plugin.title ?? "This plugin"}'s editor isn't open.`);
      return editor;
    };
    channel.handle("editor.data", async () => {
      const { controls, latest } = opened();
      return controls.data ? await controls.data() : latest();
    });
    channel.handle("editor.set", async (data: PluginEditorData) => {
      const { controls } = opened();
      if (!controls.set) throw new Error("This editor doesn't take changes from outside.");
      await controls.set(data);
    });
    channel.handle("editor.undo", () => opened().controls.undo?.());
    channel.handle("editor.redo", () => opened().controls.redo?.());
  };
  window.addEventListener("message", onMessage);
  window.parent.postMessage(readyMessage(PLUGIN_READY_MESSAGE, location.hash), "*");
}
