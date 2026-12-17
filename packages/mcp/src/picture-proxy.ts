/**
 * The proxy every request of a browser picturing a page goes through, so what's on this computer and its network
 * stays out of reach however the page asks: the browser's routes see only the first request, never a redirect, and
 * a host name checked by its spelling can resolve to a private address. The proxy resolves each host itself, refuses
 * one that resolves to this computer or a private network, and connects to the address it checked, so a name can't
 * resolve to another between the check and the connection. The site's own address is resolved once, as the proxy
 * starts, and always reached there, so its name can't be pointed somewhere else afterwards. It may be on this
 * computer only where it's written as this computer's own address, such as a development server's `localhost`, and
 * then every address it resolves to must be this computer's, and never on a private network, since the site's address
 * can come from its content, which editors change. What it asks the site for over plain http is checked as the
 * browser's routes check the first request (`mayLoad`), since a redirect there keeps its method.
 */
import type { LookupAddress, LookupOneOptions } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import { createServer, request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { type AddressInfo, connect, isIP, type LookupFunction, type Socket } from "node:net";
import { pipeline } from "node:stream";
import { isLoopbackHost, isPrivateHost } from "@goodfellow-cms/core";
import { ToolError } from "./content.js";

/** Every address a host name resolves to. */
export type Lookup = (host: string) => Promise<string[]>;

const systemLookup: Lookup = async (host) => (await dnsLookup(host, { all: true })).map((found) => found.address);

/** A running proxy: its address, for the browser's `proxy.server`. */
export interface PictureProxy {
  server: string;
  close(): Promise<void>;
}

/** A host as `isPrivateHost()` reads it: IPv6 addresses in brackets, as in an address. */
const asHost = (address: string) => (isIP(address) === 6 ? `[${address}]` : address);

/** The host without an address's brackets, for connecting. */
const bare = (host: string) => host.replace(/^\[(.*)\]$/, "$1");

/** `host:port` as a CONNECT request names it, IPv6 hosts in brackets. */
function hostAndPort(target: string): { host: string; port: number } | undefined {
  const match = /^(\[[^\]]+\]|[^:[\]]+):(\d{1,5})$/.exec(target);
  const port = Number(match?.[2]);
  return match?.[1] && port > 0 && port < 65_536 ? { host: match[1].toLowerCase(), port } : undefined;
}

/** Where the proxy connects: a host by name with the addresses it was checked at, or an address. */
interface Destination {
  host: string;
  /** The addresses `host` resolves to, which connecting uses rather than looking it up again. */
  addresses: string[];
}

/** A lookup for `net.connect()` and `http.request()` that answers only with `addresses`, already checked. */
function pinned(addresses: string[]): LookupFunction {
  return ((
    _host: string,
    options: LookupOneOptions & { all?: boolean },
    callback: (error: Error | null, address: string | LookupAddress[], family?: number) => void,
  ) => {
    const found = addresses.map((address) => ({ address, family: isIP(address) }));
    if (found.length === 0) callback(Object.assign(new Error("Not found"), { code: "ENOTFOUND" }), "", 0);
    else if (options.all) callback(null, found);
    else callback(null, found[0]?.address ?? "", found[0]?.family);
  }) as LookupFunction;
}

/**
 * Where the proxy may connect for `host` and `port`: the site's own host, at the addresses it had as the proxy
 * started, else every address the host resolves to where none of them is private, or nothing.
 */
async function destination(
  site: URL,
  siteAddresses: string[],
  host: string,
  port: number,
  lookup: Lookup,
): Promise<Destination | undefined> {
  const sitePort = Number(site.port || (site.protocol === "https:" ? 443 : 80));
  if (host === site.hostname.toLowerCase() && port === sitePort) return { host: bare(host), addresses: siteAddresses };
  if (isPrivateHost(host)) return undefined;
  const addresses = isIP(bare(host)) ? [bare(host)] : await lookup(bare(host)).catch(() => []);
  if (addresses.length === 0 || addresses.some((address) => isPrivateHost(asHost(address)))) return undefined;
  return { host: bare(host), addresses };
}

/** What the proxy is given besides the site. */
export interface PictureProxyOptions {
  lookup?: Lookup;
  /** Whether the browser may ask the site for `target` with `method`; anything else is refused. */
  mayLoad?: (target: URL, method: string) => boolean;
  /** When, in `Date.now()`'s terms, looking the site's host up must have finished, so a stalled lookup can't hold the screenshot past its time. */
  until?: number;
}

/** A refusal once `ms` milliseconds have passed, if `promise` hasn't settled by then. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Looking up the site's address took too long.")), Math.max(0, ms));
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Headers for the next hop: without the ones only the proxy is for. */
function forwarded(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !/^(?:proxy-|connection$|keep-alive$)/i.test(name)),
  );
}

/** Starts a proxy on this computer for picturing pages at `site`. */
export async function pictureProxy(site: URL, options: PictureProxyOptions = {}): Promise<PictureProxy> {
  const lookup = options.lookup ?? systemLookup;
  const mayLoad = options.mayLoad ?? (() => true);
  const siteHost = bare(site.hostname);
  const asked = lookup(siteHost).catch(() => []);
  // A lookup past the deadline fails here, before there's a listener, so nothing is left to close.
  const siteAddresses = isIP(siteHost)
    ? [siteHost]
    : await (options.until === undefined ? asked : within(asked, options.until - Date.now()));
  // A site on this computer is written as its address, and leads nowhere else; any other leads nowhere private.
  const allowed = isLoopbackHost(site.hostname)
    ? (address: string) => isLoopbackHost(asHost(address))
    : (address: string) => !isPrivateHost(asHost(address));
  if (!siteAddresses.every(allowed)) {
    if (isLoopbackHost(site.hostname)) {
      throw new ToolError(
        `There's no picture: ${site.hostname} is a name for this computer, but it leads to an address that isn't this computer's. Picture the site at localhost or 127.0.0.1 instead.`,
      );
    }
    throw new ToolError(
      `There's no picture: ${site.hostname} leads to this computer or a private network, which pictures never show. A site on this computer can be pictured at a localhost address, such as its development server's.`,
    );
  }
  // Every connection, the browser's and the proxy's own, so closing ends them all.
  const sockets = new Set<Socket>();
  const keep = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  };
  let closed = false;
  const server = createServer((request, response) => {
    // Plain http: only the site's own, since everything else a picture may load is https.
    let target: URL | undefined;
    try {
      target = new URL(request.url ?? "");
    } catch {}
    if (target?.protocol !== "http:" || target.origin !== site.origin || !mayLoad(target, request.method ?? "GET")) {
      response.writeHead(403, { "content-type": "text/plain" }).end("Refused");
      return;
    }
    const onward = httpRequest(
      {
        host: siteHost,
        port: target.port || 80,
        method: request.method,
        path: `${target.pathname}${target.search}`,
        headers: forwarded(request.headers),
        agent: false,
        lookup: pinned(siteAddresses),
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        // An answer cut off ends the browser's too, and the browser going ends the site's.
        pipeline(answer, response, () => onward.destroy());
      },
    );
    onward.on("socket", keep);
    onward.on("error", () => response.destroy());
    response.on("close", () => onward.destroy());
    pipeline(request, onward, () => {});
  });
  server.on("connect", (request, client: Socket, head: Buffer) => {
    client.on("error", () => client.destroy());
    let upstream: Socket | undefined;
    // Set before looking the host up, so a browser that goes meanwhile leaves nothing open.
    client.on("close", () => upstream?.destroy());
    const target = hostAndPort(request.url ?? "");
    const refuse = () => {
      client.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    };
    if (!target) return refuse();
    void destination(site, siteAddresses, target.host, target.port, lookup).then((found) => {
      if (closed || client.destroyed) return;
      if (!found) return refuse();
      const opened = connect({ port: target.port, host: found.host, lookup: pinned(found.addresses) }, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length > 0) opened.write(head);
        opened.pipe(client);
        client.pipe(opened);
      });
      upstream = opened;
      keep(opened);
      opened.on("error", () => client.destroy());
      opened.on("close", () => client.destroy());
    });
  });
  server.on("connection", keep);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    server: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((done) => {
        closed = true;
        for (const socket of sockets) socket.destroy();
        server.close(() => done());
      }),
  };
}
