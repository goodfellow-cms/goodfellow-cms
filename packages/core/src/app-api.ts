import { ADMIN_TEXT_DIR } from "./content/admin-text.js";
import {
  COLLECTION_SETTINGS_FILE,
  COLLECTIONS_DIR,
  COMPONENTS_DIR,
  CONTENT_DIR,
  HOOKS_DIR,
  INSTALLED_BLOCKS_DIR,
  INSTALLED_PLUGINS_FILE,
  INSTALLED_PLUGINS_INDEX,
  LIB_DIR,
  MEDIA_FILE,
  MEDIA_STORAGE_FILE,
  MENUS_FILE,
  PAGES_DIR,
  PERMISSIONS_FILE,
  REDIRECTS_FILE,
  SITE_FILE,
  SYNCED_BLOCKS_DIR,
  THEME_FILE,
  UPDATES_FILE,
} from "./content/paths.js";
import type { FileChange } from "./content/store.js";
import type { GitUser } from "./git.js";
import { trimChars } from "./trim.js";

/**
 * The header every request from the admin panel carries. Browsers send custom
 * headers to another site only after asking it (a CORS preflight), which the
 * API never answers, so another site can't make an editor's browser publish.
 */
export const APP_API_HEADER = "x-goodfellow-request";

/** What an editor may do on a full-stack site, as its own sign-in says. */
export type AppRole =
  /** Edits and publishes pages, collections' items, media, menus and the header and footer. */
  | "editor"
  /** Also changes Site Settings, redirects, collections' settings and templates, and blocks. */
  | "owner";

/** Who the site's own sign-in says is using the admin panel. */
export interface AppEditor {
  /** What stays the same about them, such as their username or email address. Shown as who's signed in. */
  login: string;
  /** Their name, shown in the admin panel and named as the author of what they publish. */
  name: string;
  /** Their email address, named with their name as the author of what they publish. */
  email: string;
  avatarUrl?: string;
  role: AppRole;
}

/** The admin panel's view of a session, from the `session` endpoint. */
export type AppSession =
  | {
      signedIn: true;
      user: GitUser;
      role: AppRole;
      /** Where signing out goes, if the site has an address for it. */
      signOut?: string;
      /** The AI services the site's server has keys for. */
      ai: string[];
      /** The site's repository holds only its content, as `GitBackend.contentOnly`. */
      contentOnly?: boolean;
      /** Changes to the site's code, such as adding blocks, go to a developer for review (`AppApiOptions.codeChanges`). */
      codeReview?: boolean;
      /**
       * The server checks plugins and themes installed before they're old
       * enough (`AppApiOptions.provenance`), so owners may install updates
       * whose provenance allows it early.
       */
      earlyInstalls?: boolean;
    }
  | {
      signedIn: false;
      /** Where to sign in. */
      signIn: string;
      /** Signed in, but the site's sign-in says they may not edit it. */
      notAllowed?: boolean;
      signOut?: string;
    };

/**
 * A path as Windows and macOS may read it where the repository is checked out there, to compare with the paths
 * Goodfellow writes, which are all lowercase ASCII: letter case aside, including letters that only fold to one such as
 * `ſ` and `ı`, compatibility forms as one, characters macOS passes over (such as U+200C) left out, and each folder's
 * and file's stream after a `:` and trailing dots and spaces left out, which Windows drops. So `content/CODE/head.html`,
 * `content/ſtyles/custom.css`, `content/code./head.html` and `content/site.json::$DATA` all name the owners' files they
 * read as.
 */
export function pathKey(path: string): string {
  return path
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize("NFKC")
    .toUpperCase()
    .toLowerCase()
    .split("/")
    .map((part) => {
      const colon = part.indexOf(":");
      return trimChars(colon < 0 ? part : part.slice(0, colon), ". ", { start: false });
    })
    .join("/");
}

/** Files read to decide whether a publish is allowed, or what to ask first, so a publish holds each only once. */
const CHECKED_FILES = new Set([
  INSTALLED_PLUGINS_FILE,
  INSTALLED_PLUGINS_INDEX,
  MEDIA_STORAGE_FILE,
  "package.json",
  THEME_FILE,
]);

/**
 * Whether changes hold two to one file, since only one would be kept: the same path twice, or a file that's checked
 * (`CHECKED_FILES`) under two spellings (`pathKey()`). Other files may differ in letter case alone, as when renamed.
 */
export function changesFileTwice(changes: readonly FileChange[]): boolean {
  const files = changes.map(({ path }) => {
    const key = pathKey(path);
    return CHECKED_FILES.has(key) ? key : path;
  });
  return new Set(files).size !== files.length;
}

/** A short name Windows gives a long one, such as `CONTEN~1` for `content`, which may be any folder's or file's. */
const SHORT_NAME = /^[^.~]{1,6}~\d+(\.[^.]{0,3})?$/;

/** Where Goodfellow's own files are in `content/`. A plugin's files, anywhere else there, may have any name. */
const CONTENT_FILES = new Set([MENUS_FILE, MEDIA_FILE, MEDIA_STORAGE_FILE]);
const CONTENT_FOLDERS = [PAGES_DIR, COLLECTIONS_DIR, SYNCED_BLOCKS_DIR, `${CONTENT_DIR}/layout`];

/** A layout's or a synced block's file in one language, whose code may have capitals: `content/layout/header.pt-BR.json`. */
const LANGUAGE_FILE = /^content\/(?:layout|synced-blocks)\/[a-z0-9-]+\.[a-z]{2,3}(?:-[A-Za-z0-9]+)*\.json$/;

/**
 * Whether a path is another spelling (`pathKey()`) of one of Goodfellow's own files in `content/`, such as
 * `content/PAGES/about.json`. Goodfellow never writes one, and checks of a page or an item look for it as it's written,
 * so they'd miss the file it would replace where the repository is checked out on Windows or macOS.
 */
export function isOtherSpelling(path: string): boolean {
  const key = pathKey(path);
  if (key === path || LANGUAGE_FILE.test(path)) return false;
  return CONTENT_FILES.has(key) || CONTENT_FOLDERS.some((dir) => key.startsWith(`${dir}/`));
}

/**
 * Files only owners may change: Site Settings, redirects and updates, editors'
 * permissions, custom CSS and code, collections' settings and templates, the
 * admin panel's text, and installed blocks' code, any path with a part that may
 * be a short name for another, since it may name one of those, and a page's or
 * another content file's path in another spelling (`isOtherSpelling()`).
 */
export function isSettingsPath(written: string): boolean {
  const path = pathKey(written);
  if (path.split("/").some((part) => SHORT_NAME.test(part))) return true;
  if (isOtherSpelling(written)) return true;
  if (path === SITE_FILE || path === REDIRECTS_FILE || path === UPDATES_FILE || path === PERMISSIONS_FILE) return true;
  if (path.startsWith(`${CONTENT_DIR}/styles/`) || path.startsWith(`${CONTENT_DIR}/code/`)) return true;
  // The admin panel's words, which every editor reads.
  if (path.startsWith(`${ADMIN_TEXT_DIR}/`)) return true;
  if (path.startsWith(`${COLLECTIONS_DIR}/`) && path.endsWith(`/${COLLECTION_SETTINGS_FILE}`)) return true;
  return [INSTALLED_BLOCKS_DIR, COMPONENTS_DIR, LIB_DIR, HOOKS_DIR].some((dir) => path.startsWith(`${dir}/`));
}
