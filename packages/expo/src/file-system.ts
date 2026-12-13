/**
 * The app's copy of the site in its own files, with expo-file-system, so it's
 * there when the app opens offline. Kept in the app's documents, which the
 * phone doesn't clear the way it clears caches.
 */
import { Directory, File, Paths } from "expo-file-system";
import { type ContentStorage, isKeptName, MANIFEST_FILE } from "./sync.js";

/**
 * A kept file's name as the folders and name it's at, refusing any that could
 * be the folder itself or outside it (`isKeptName()`), since the phone's file
 * system reads names as parts of an address.
 */
function parts(name: string): string[] {
  if (name !== MANIFEST_FILE && !isKeptName(name)) throw new Error(`Not a file the app keeps: ${JSON.stringify(name)}`);
  return name.split("/");
}

/** Every file in a folder and those within it, by name from `root`. */
function listed(folder: Directory, prefix: string): string[] {
  if (!folder.exists) return [];
  return folder.list().flatMap((item) => {
    const name = `${prefix}${decodeURIComponent(item.uri.replace(/\/$/, "").split("/").pop() ?? "")}`;
    return item instanceof Directory ? listed(item, `${name}/`) : [name];
  });
}

/** A folder's address with its trailing slash, so `…/goodfellow/` doesn't take in `…/goodfellow-old/`. */
function folderAddress(folder: Directory): string {
  return folder.uri.endsWith("/") ? folder.uri : `${folder.uri}/`;
}

/** Whether `uri` is a file inside the folder at `within` (with its trailing slash), never the folder itself. */
function isInside(uri: string, within: string): boolean {
  return uri.startsWith(within) && uri.length > within.length;
}

/**
 * Keeps the site's copy in a folder of the app's documents, `goodfellow` unless given, such as `parish` or
 * `sites/parish/` (slashes at either end are ignored), never the documents folder itself or one outside it.
 */
export function fileStorage(folder = "goodfellow"): ContentStorage {
  const folders = folder.split("/").filter((part) => part !== "");
  if (folders.length === 0 || folders.some((part) => part === "." || part === "..")) {
    throw new Error(`Not a folder of the app's documents: ${JSON.stringify(folder)}`);
  }
  const root = new Directory(Paths.document, ...folders);
  const rootAddress = folderAddress(root);
  if (!isInside(rootAddress, folderAddress(Paths.document))) {
    throw new Error(`Not a folder of the app's documents: ${JSON.stringify(folder)}`);
  }
  /**
   * A kept file, checked again by its address once the phone's file system has read its name, so no file system that
   * reads a name differently from `isKeptName()` can reach the folder itself or outside it.
   */
  const fileAt = (name: string) => {
    const file = new File(root, ...parts(name));
    if (!isInside(file.uri, rootAddress)) throw new Error(`Not a file the app keeps: ${JSON.stringify(name)}`);
    return file;
  };
  const ready = (file: File) => {
    const parent = file.parentDirectory;
    if (!parent.exists) parent.create({ intermediates: true, idempotent: true });
    return file;
  };
  return {
    read: async (name) => {
      const file = fileAt(name);
      return file.exists ? file.text() : undefined;
    },
    write: async (name, text) => {
      ready(fileAt(name)).write(text);
    },
    remove: async (name) => {
      const file = fileAt(name);
      if (file.exists) file.delete();
    },
    list: async () => listed(root, ""),
    download: async (url, name) => {
      const file = ready(fileAt(name));
      if (file.exists) file.delete();
      await File.downloadFileAsync(url, file, { idempotent: true });
      // Shown from the file it was asked to keep, checked above, never an address the download gives back.
      if (!file.exists) throw new Error(`Not downloaded where asked: ${JSON.stringify(name)}`);
      return file.uri;
    },
    fileUri: async (name) => {
      const file = fileAt(name);
      return file.exists ? file.uri : undefined;
    },
  };
}
