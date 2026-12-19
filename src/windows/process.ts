import { getPlatformSupport, spawn, run as check, type ContainerRequest } from "@microsoft/mxc-sdk/v1";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { expose } from "./dev-server.ts";

export function probe() {
  if (!getPlatformSupport().availableMethods.includes("processcontainer")) throw new Error("This Windows build lacks MXC ProcessContainer. Update Windows to run isolated agents.");
  return 0;
}

// CommandLineToArgvW quoting, no cmd.exe expansion.
export const quote = (arg: string) => '"' + arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1") + '"';

export async function run(program: string, args: string[], workingDirectory: string, environment: Record<string, string>,
  f: { write: string[]; read: string[]; mask: string[]; lock: string[]; unlock: string[]; inbound_port: number | null }) {
  probe();
  const request: ContainerRequest = {
    containment: { type: "processcontainer" },
    command: program === environment.COMSPEC && args.length === 2 && args[0] === "-c"
      ? quote(program) + ' /d /s /c "' + args[1] + '"'
      : [program, ...args].map(quote).join(" "),
    workingDirectory, environment, inheritDefaultEnvironment: false,
    filesystem: { readwritePaths: [...f.write, ...f.unlock], readonlyPaths: [...f.read, ...f.lock], deniedPaths: f.mask },
    network: f.inbound_port ? {
      egress: { default: "deny" },
      ingress: { default: "deny", hostLoopback: "deny" },
    } : {
      egress: { default: "deny" },
      runtimeConfig: { networkProxy: environment.HTTP_PROXY },
      ingress: { default: "allow", hostLoopback: "allow" },
    },
    // Node initializes Win32 libraries even for console jobs.
    ui: { disable: false, clipboard: "none", allowInputInjection: false },
  };
  // Loopback filtering varies by Windows build. Check the actual policy before starting untrusted code.
  let contacted = false;
  const listener = createServer(socket => { contacted = true; socket.destroy(); });
  await new Promise<void>((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  let addressPort: number;
  try {
    const address = listener.address();
    if (!address || typeof address === "string") throw new Error("cannot verify Windows isolation");
    addressPort = address.port;
    const script = "require('net').connect(" + address.port + ",'127.0.0.1').on('connect',()=>process.exit(1))"
      + (f.inbound_port
        ? ".on('error',e=>process.exit(['EACCES','ETIMEDOUT'].includes(e.code)?0:2)).setTimeout(1000,()=>process.exit(0))"
        : ".on('error',e=>process.exit(e.code==='EACCES'?0:2))");
    const result = await check({ ...request, command: [process.execPath, "-e", script].map(quote).join(" "), timeoutMs: 5000 });
    if (contacted || result.exitCode !== 0 || result.timedOut) throw new Error("This Windows build cannot confirm host loopback isolation");
  } finally { listener.close(); }
  if (f.inbound_port) {
    if (program !== environment.COMSPEC || args.length !== 2 || args[0] !== "-c") throw new Error("expected a dev server command");
    const internal = addressPort;
    const command = args[1].replace(new RegExp("\\b" + f.inbound_port + "\\b", "g"), String(internal));
    const script = fileURLToPath(new URL("./dev-server.ts", import.meta.url));
    request.command = [process.execPath, script, String(internal), program, "/d", "/s", "/c", '"' + command + '"'].map(quote).join(" ");
    environment.PORT = String(internal);
  }
  const handle = await spawn(request);
  let close: (() => void) | undefined;
  try {
    handle.standardError?.pipe(process.stderr, { end: false });
    if (f.inbound_port) {
      close = await expose(f.inbound_port, handle.standardOutput!, handle.standardInput!, Number(new URL(environment.HTTP_PROXY!).port));
    } else {
      handle.standardOutput?.pipe(process.stdout, { end: false });
      handle.standardInput?.end();
    }
    return (await handle.wait()).exitCode;
  } finally { close?.(); handle.dispose(); }
}
