import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isAbsolute, relative, sep } from "node:path";
import { EDITOR_FRAME_HEADERS, SITE_HEADERS } from "@goodfellow-cms/core";
import { isServedFrameFile } from "@goodfellow-cms/core/node";
import { addHeaders, setHeaders, staysInside } from "./host-headers.js";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  map: "application/json",
  png: "image/png",
  woff: "font/woff",
  woff2: "font/woff2",
};

/**
 * Sends `file`, in the frame's folder `folder` (the editor's, or a plugin's), as `res`'s answer, and says whether it
 * did: `false` where it isn't there, or isn't in the folder once links are followed, for the next middleware. A file
 * the folder may not hold (`isServedFrameFile()`), such as a page a module brought, which the build stopped at but
 * leaves where it is until the module no longer brings it, gets a 404, so it never opens at this address. Each goes
 * with the headers hosts give frames' folders (`EDITOR_FRAME_HEADERS`): sandboxed as the admin panel frames them,
 * so one opened on its own has no address of the admin panel's either.
 */
export async function sendFrameFile(
  req: IncomingMessage,
  res: ServerResponse,
  folder: string,
  file: string,
): Promise<boolean> {
  const path = relative(folder, file);
  if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) return false;
  if (!(await staysInside(folder, file))) return false;
  if (!(await isServedFrameFile(file, path.split(sep).join("/")))) {
    res.writeHead(404).end();
    return true;
  }
  let data: Buffer;
  try {
    data = await readFile(file);
  } catch {
    return false;
  }
  const headers = addHeaders(addHeaders(new Map(), SITE_HEADERS), EDITOR_FRAME_HEADERS);
  addHeaders(headers, {
    "Content-Type": TYPES[file.slice(file.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  setHeaders(res, headers);
  res.end(req.method === "HEAD" ? undefined : data);
  return true;
}
