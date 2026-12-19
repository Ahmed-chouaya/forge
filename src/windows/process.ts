import { getPlatformSupport, spawn, run as check, type ContainerRequest } from "@microsoft/mxc-sdk/v1";
import { createServer } from "node:net";

export function probe() {
  if (!getPlatformSupport().availableMethods.includes("processcontainer")) throw new Error("This Windows build lacks MXC ProcessContainer. Update Windows to run isolated agents.");
  return 0;
}

// CommandLineToArgvW quoting, no cmd.exe expansion.
export const quote = (arg: string) => '"' + arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1") + '"';

export async function run(program: string, args: string[], workingDirectory: string, environment: Record<string, string>,
  f: { write: string[]; read: string[]; mask: string[]; lock: string[]; unlock: string[] }) {
  probe();
  const request: ContainerRequest = {
    containment: { type: "processcontainer" },
    command: program === environment.COMSPEC && args.length === 2 && args[0] === "-c"
      ? quote(program) + ' /d /s /c "' + args[1] + '"'
      : [program, ...args].map(quote).join(" "),
    workingDirectory, environment, inheritDefaultEnvironment: false,
    filesystem: { readwritePaths: [...f.write, ...f.unlock], readonlyPaths: [...f.read, ...f.lock], deniedPaths: f.mask },
    network: {
      egress: { default: "deny" },
      runtimeConfig: { networkProxy: environment.HTTP_PROXY },
      ingress: { default: "allow", hostLoopback: "allow" },
    },
    // Node initializes Win32 libraries even for console jobs.
    ui: { disable: false, clipboard: "none", allowInputInjection: false },
  };
  // Loopback filtering varies by Windows build. Check the actual policy before starting untrusted code.
  const listener = createServer(socket => socket.destroy());
  await new Promise<void>((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  try {
    const address = listener.address();
    if (!address || typeof address === "string") throw new Error("cannot verify Windows isolation");
    const script = "require('net').connect(" + address.port + ",'127.0.0.1').on('connect',()=>process.exit(1)).on('error',e=>process.exit(e.code==='EACCES'?0:2))";
    const result = await check({ ...request, command: [process.execPath, "-e", script].map(quote).join(" "), timeoutMs: 5000 });
    if (result.exitCode !== 0 || result.timedOut) throw new Error("This Windows build cannot confirm host loopback isolation");
  } finally { listener.close(); }
  const handle = await spawn(request);
  try {
    handle.standardOutput?.pipe(process.stdout, { end: false });
    handle.standardError?.pipe(process.stderr, { end: false });
    handle.standardInput?.end();
    return (await handle.wait()).exitCode;
  } finally { handle.dispose(); }
}
