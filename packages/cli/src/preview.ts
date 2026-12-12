import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, relative, resolve, sep } from "node:path";
import { MEDIA_DIR, normalizeBase } from "@goodfellow-cms/core";
import { isAllowedDevHost } from "@goodfellow-cms/core/node";
import { addHeaders, headersFor, mediaFileHeaders, readHeaderRules, setHeaders, staysInside } from "./host-headers.js";

export interface PreviewOptions {
  root?: string;
  outDir?: string;
  base?: string;
  port?: number;
  /** Let other computers on the network see the preview, by this computer's IP address, which by default only this one can. */
  network?: boolean;
}

/** Whether a request comes from this computer. */
function fromThisComputer(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
};

async function isFile(path: string): Promise<boolean> {
  return stat(path).then(
    (info) => info.isFile(),
    () => false,
  );
}

/**
 * Sends `file` with `status`, with the headers a host would: the build's own
 * `_headers` rules for the address (`readHeaderRules()`), browsers never
 * guessing a file's type, whatever the build wrote, and the media library's
 * SVGs sandboxed.
 * Nothing but the headers for `HEAD`.
 */
async function send(
  res: ServerResponse,
  status: number,
  file: string,
  { pathname, outDir, head }: { pathname: string; outDir: string; head: boolean },
): Promise<void> {
  const rules = await readFile(join(outDir, "_headers"), "utf8").then(readHeaderRules, () => []);
  const headers = headersFor(rules, pathname);
  addHeaders(headers, { "X-Content-Type-Options": "nosniff" });
  // The media library's SVGs sandboxed, as the rules would, by the folder as a disk that ignores case finds it too.
  if (
    relative(outDir, file)
      .split(sep)
      .join("/")
      .toLowerCase()
      .startsWith(`${MEDIA_DIR.slice("public/".length)}/`)
  ) {
    addHeaders(headers, mediaFileHeaders(file));
  }
  addHeaders(headers, { "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream" });
  res.statusCode = status;
  setHeaders(res, headers);
  if (head) res.end();
  else createReadStream(file).pipe(res);
}

/**
 * Serves a built site the way static hosts do: `/about` serves `about/index.html`,
 * and anything missing gets `404.html`. Only files in the build's folder, once
 * links are followed, and only to this computer, unless `network` says otherwise.
 */
export async function preview(options: PreviewOptions = {}): Promise<Server> {
  const root = resolve(options.root ?? ".");
  const outDir = resolve(root, options.outDir ?? "dist");
  const base = normalizeBase(options.base);
  const port = options.port ?? 4322;

  const server = createServer(async (req, res) => {
    // A preview may show what isn't published yet, so others on the network see it only when asked. Nor, even
    // with --network, does it answer a website that points its own name at this computer (DNS rebinding), which the
    // developer's own browser then opens with that name, as goodfellow dev refuses it: other computers open it by
    // this computer's IP address.
    if ((!options.network && !fromThisComputer(req.socket.remoteAddress)) || !isAllowedDevHost(req.headers.host)) {
      res.writeHead(403, { "Content-Type": "text/plain" }).end("This preview is only for this computer.");
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    const head = req.method === "HEAD";
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
    } catch {
      res.writeHead(400).end("Bad request");
      return;
    }
    if (!`${pathname}/`.startsWith(base)) {
      res.writeHead(302, { Location: base }).end();
      return;
    }

    const relativePath = normalize(pathname.slice(base.length - 1));
    const target = join(outDir, relativePath);
    if (target !== outDir && !target.startsWith(outDir + sep)) {
      res.writeHead(403).end();
      return;
    }

    // `/about` is `about.html` too, but the folder itself has no file beside it to serve.
    // A folder's page takes the rules of its address with the slash, as hosts send `/admin` to `/admin/` first.
    const folder = pathname.endsWith("/") ? pathname : `${pathname}/`;
    const candidates: [string, string][] = [
      [target, pathname],
      [join(target, "index.html"), folder],
      ...(target === outDir ? [] : [[`${target}.html`, pathname] as [string, string]]),
    ];
    for (const [candidate, rulePath] of candidates) {
      // A link in the build's folder never serves a file outside it.
      if ((await isFile(candidate)) && (await staysInside(outDir, candidate))) {
        await send(res, 200, candidate, { pathname: rulePath, outDir, head });
        return;
      }
    }

    const notFound = join(outDir, "404.html");
    if ((await isFile(notFound)) && (await staysInside(outDir, notFound))) {
      await send(res, 404, notFound, { pathname, outDir, head });
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    }
  });

  // Only this computer can reach it unless it's shared with the network, which then checks each request's name.
  await new Promise<void>((done) =>
    options.network ? server.listen(port, done) : server.listen(port, "127.0.0.1", done),
  );
  console.log(`  Preview: http://localhost:${port}${base}`);
  return server;
}
