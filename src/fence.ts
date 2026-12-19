import { createServer, request as httpRequest } from "node:http";
import { connect, isIP, type AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { lookup } from "node:dns/promises";

export type FenceOptions = { cwd: string; evidence?: string; inbound?: number; toHost?: (number | undefined)[] };

export function fencedShell(command: string, opts: FenceOptions, wrap = process.env.FORGE_WRAP): [string, string[]] {
  if (!wrap && process.platform === "win32") return [process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", command]];
  if (!wrap) return ["sh", ["-c", command]];
  const args = ["wrap", "--cwd", opts.cwd];
  if (opts.evidence) args.push("--evidence", opts.evidence);
  if (opts.inbound) args.push("--inbound", String(opts.inbound));
  for (const port of opts.toHost ?? []) if (port) args.push("--to-host", String(port));
  return [wrap, [...args, "--", "sh", "-c", command]];
}

export const portOf = (url: string | undefined): number | undefined => {
  if (!url) return undefined;
  const u = new URL(url);
  return Number(u.port || (u.protocol === "https:" ? 443 : 80));
};

type Lookup = (host: string) => Promise<{ address: string }[]>;

/** The only way out for forge's verifier browser (it runs on the host, outside the fence): every connection, whatever made
 *  it (a redirect, a frame, a worker, a WebSocket, a refetch after DNS changed), is resolved here once, checked by
 *  `refusal`, and made to exactly the address checked. Refused ones get 403 and are reported through `onRefuse`. */
export async function egressProxy(refusal: (address: string, port: number) => string | null, onRefuse: (target: string, why: string) => void, resolve: Lookup = (h) => lookup(h, { all: true })): Promise<{ url: string; close: () => void }> {
  const pick = async (host: string, port: number): Promise<string> => {
    const h = host.replace(/^\[|\]$/g, "");
    const addresses = isIP(h) ? [h] : (await resolve(h).catch(() => [])).map((a) => a.address);
    const why = addresses.length ? addresses.map((a) => refusal(a, port)).find(Boolean) : `${host} does not resolve`;
    if (why) {
      onRefuse(`${host}:${port}`, why);
      throw new Error(why);
    }
    return addresses[0]!;
  };
  const server = createServer(async (req, res) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "");
      if (url.protocol !== "http:") throw new Error();
    } catch {
      return void res.writeHead(400).end();
    }
    const port = Number(url.port || 80);
    const address = await pick(url.hostname, port).catch((e: Error) => (res.writeHead(403, { "content-type": "text/plain" }).end(`forge blocked: ${e.message}`), null));
    if (!address) return;
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !HOP.includes(k)));
    const up = httpRequest({ host: address, port, method: req.method, path: url.pathname + url.search, headers, setHost: false }, (r) => {
      res.writeHead(r.statusCode ?? 502, Object.fromEntries(Object.entries(r.headers).filter(([k]) => !HOP.includes(k))));
      r.pipe(res);
    });
    up.on("error", () => res.destroy());
    req.pipe(up);
  });
  // https:, ws: and wss: come as CONNECT tunnels.
  server.on("connect", async (req, socket: Duplex, head: Buffer) => {
    socket.on("error", () => {});
    let target: URL;
    try {
      target = new URL(`tcp://${req.url}`);
      if (!target.port) throw new Error();
    } catch {
      return void socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    }
    const port = Number(target.port);
    const address = await pick(target.hostname, port).catch(() => null);
    if (!address) return void socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    const up = connect(port, address, () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      up.write(head);
      up.pipe(socket).pipe(up);
    });
    up.on("error", () => socket.destroy());
    socket.on("close", () => up.destroy());
  });
  // No upgrade listener: a plain ws: request through the proxy is closed, or forwarded as an ordinary checked request.
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => (server.closeAllConnections(), server.close()) };
}

const HOP = ["connection", "keep-alive", "proxy-connection", "proxy-authorization", "transfer-encoding", "upgrade", "te", "trailer"];
