// The Windows proxy policy blocks host connections into the container. Carry only
// the assigned dev server over its stdio, one HTTP/2 stream per browser socket.
import { spawn } from "node:child_process";
import { connect, performServerHandshake } from "node:http2";
import { connect as dial, createServer } from "node:net";
import { Duplex, Readable, Writable } from "node:stream";

function pipePair(input: Readable, output: Writable) {
  return Duplex.fromWeb({ readable: Readable.toWeb(input), writable: Writable.toWeb(output) });
}

function link(left: Duplex, right: Duplex) {
  left.on("error", () => right.destroy()).on("close", () => right.destroy());
  right.on("error", () => left.destroy()).on("close", () => left.destroy());
  left.pipe(right).pipe(left);
}

export async function expose(port: number, readable: Readable, writable: Writable) {
  const client = connect("http://localhost", { createConnection: () => pipePair(readable, writable) });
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
  session.on("stream", stream => {
    stream.respond({ ":status": 200 });
    link(stream, dial(Number(port), "127.0.0.1").once("error", e => console.error("Dev server", e.message)));
  });
  const child = spawn(program, args, { stdio: ["ignore", 2, 2], windowsVerbatimArguments: process.platform === "win32" });
  session.on("close", () => child.kill()).on("error", () => child.kill());
  child.on("exit", code => process.exit(code ?? 1));
}
