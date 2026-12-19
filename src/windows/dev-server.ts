// The Windows proxy policy blocks host connections into the container. Carry only
// the assigned dev server over its stdio, one HTTP/2 stream per browser socket.
import { spawn } from "node:child_process";
import { connect, performServerHandshake, type ServerHttp2Stream } from "node:http2";
import { connect as dial, createServer, type Socket } from "node:net";
import { Duplex, Readable, Writable } from "node:stream";

function pipePair(input: Readable, output: Writable) {
  return Duplex.fromWeb({ readable: Readable.toWeb(input), writable: Writable.toWeb(output) });
}

function link(left: Duplex, right: Duplex) {
  left.on("error", () => right.destroy()).on("close", () => right.destroy());
  right.on("error", () => left.destroy()).on("close", () => left.destroy());
  left.pipe(right).pipe(left);
}

export async function expose(port: number, readable: Readable, writable: Writable, proxyPort: number) {
  const client = connect("http://localhost", { createConnection: () => pipePair(readable, writable) });
  // Only the host chooses the outbound destination. Every request goes through the checking proxy.
  function acceptProxy() {
    const stream = client.request({ ":method": "POST", ":path": "/proxy" }, { endStream: false });
    stream.on("error", () => client.destroy());
    stream.once("response", () => {
      if (client.closed || client.destroyed) return;
      link(stream, dial(proxyPort, "127.0.0.1"));
      acceptProxy();
    });
  }
  acceptProxy();
  const server = createServer(socket => {
    if (client.closed || client.destroyed) return void socket.destroy();
    const stream = client.request({ ":method": "POST", ":path": "/" }, { endStream: false });
    link(socket, stream);
  });
  const close = () => { server.close(); client.destroy(); };
  client.on("error", close).on("close", () => server.close());
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  return close;
}

if (import.meta.main) {
  const [, , port, program, ...args] = process.argv;
  const session = performServerHandshake(pipePair(process.stdin, process.stdout));
  const pending: Socket[] = [];
  let waiting: ServerHttp2Stream | undefined;
  function pair() {
    if (!waiting || !pending.length) return;
    waiting.respond({ ":status": 200 });
    link(waiting, pending.shift()!);
    waiting = undefined;
  }
  session.on("stream", (stream, headers) => {
    if (headers[":path"] === "/proxy") {
      waiting = stream;
      pair();
    } else {
      stream.respond({ ":status": 200 });
      link(stream, dial(Number(port), "127.0.0.1"));
    }
  });
  const proxy = createServer(socket => {
    if (pending.length >= 64) return void socket.destroy();
    socket.on("error", () => socket.destroy());
    pending.push(socket);
    pair();
  });
  await new Promise<void>((resolve, reject) => proxy.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = proxy.address();
  if (!address || typeof address === "string") throw new Error("No private proxy port");
  for (const key of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]) process.env[key] = "http://127.0.0.1:" + address.port;
  const child = spawn(program, args, { stdio: ["ignore", 2, 2], windowsVerbatimArguments: process.platform === "win32" });
  session.on("close", () => child.kill()).on("error", () => child.kill());
  child.on("exit", code => process.exit(code ?? 1));
}
