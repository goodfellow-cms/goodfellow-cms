/**
 * The proxy every request of a browser picturing a page goes through, so what's on this computer and its network
 * stays out of reach however the page asks: the browser's routes see only the first request, never a redirect, and
 * a host name checked by its spelling can resolve to a private address. The proxy resolves each host itself, refuses
 * one that resolves to this computer or a private network, and connects to the address it checked, so a name can't
 * resolve to another between the check and the connection. The site's own address is the one exception, since a
 * development server's is on this computer.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { createServer, request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { type AddressInfo, connect, isIP, type Socket } from "node:net";
import { isPrivateHost } from "@goodfellow-cms/core";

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

/**
 * Where the proxy may connect for `host` and `port`: the site's own host as it's named, else the first address the
 * host resolves to where none of them is private, or nothing.
 */
async function destination(site: URL, host: string, port: number, lookup: Lookup): Promise<string | undefined> {
  const sitePort = Number(site.port || (site.protocol === "https:" ? 443 : 80));
  if (host === site.hostname.toLowerCase() && port === sitePort) return bare(host);
  if (isPrivateHost(host)) return undefined;
  const addresses = isIP(bare(host)) ? [bare(host)] : await lookup(bare(host)).catch(() => []);
  if (addresses.length === 0 || addresses.some((address) => isPrivateHost(asHost(address)))) return undefined;
  return addresses[0];
}

/** Headers for the next hop: without the ones only the proxy is for. */
function forwarded(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !/^(?:proxy-|connection$|keep-alive$)/i.test(name)),
  );
}

/** Starts a proxy on this computer for picturing pages at `site`. */
export async function pictureProxy(site: URL, lookup: Lookup = systemLookup): Promise<PictureProxy> {
  const sockets = new Set<Socket>();
  const server = createServer((request, response) => {
    // Plain http: only the site's own, since everything else a picture may load is https.
    let target: URL | undefined;
    try {
      target = new URL(request.url ?? "");
    } catch {}
    if (target?.protocol !== "http:" || target.origin !== site.origin) {
      response.writeHead(403, { "content-type": "text/plain" }).end("Refused");
      return;
    }
    const onward = httpRequest(
      {
        host: bare(target.hostname),
        port: target.port || 80,
        method: request.method,
        path: `${target.pathname}${target.search}`,
        headers: forwarded(request.headers),
        agent: false,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    onward.on("error", () => response.destroy());
    request.pipe(onward);
  });
  server.on("connect", (request, client: Socket, head: Buffer) => {
    client.on("error", () => client.destroy());
    const target = hostAndPort(request.url ?? "");
    const refuse = () => {
      client.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    };
    if (!target) return refuse();
    void destination(site, target.host, target.port, lookup).then((address) => {
      if (!address) return refuse();
      const upstream = connect(target.port, address, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length > 0) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on("error", () => client.destroy());
      client.on("close", () => upstream.destroy());
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    server: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((done) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => done());
      }),
  };
}
