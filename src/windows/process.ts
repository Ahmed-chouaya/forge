import { getPlatformSupport, spawn } from "@microsoft/mxc-sdk/v1";

export function probe() {
  if (!getPlatformSupport().availableMethods.includes("processcontainer")) throw new Error("This Windows build lacks MXC ProcessContainer. Update Windows to run isolated agents.");
  return 0;
}

// CommandLineToArgvW quoting, no cmd.exe expansion.
export const quote = (arg: string) => '"' + arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1") + '"';

export async function run(program: string, args: string[], workingDirectory: string, environment: Record<string, string>,
  f: { write: string[]; read: string[]; mask: string[]; lock: string[]; unlock: string[]; host_ports: number[]; inbound_port: number | null }, proxyPort: number) {
  probe();
  const handle = await spawn({
    containment: { type: "processcontainer" },
    command: [program, ...args].map(quote).join(" "), workingDirectory, environment, inheritDefaultEnvironment: false,
    filesystem: { readwritePaths: [...f.write, ...f.unlock], readonlyPaths: [...f.read, ...f.lock], deniedPaths: f.mask },
    network: {
      egress: { default: "deny", allow: [{ to: [{ cidr: "127.0.0.1/32" }], ports: [proxyPort, ...f.host_ports].map(port => ({ protocol: "tcp", port })) }] },
      ingress: { default: "allow", hostLoopback: "allow" },
    },
    // Node initializes Win32 libraries even for console jobs.
    ui: { disable: false, clipboard: "none", allowInputInjection: false },
  });
  try {
    handle.standardOutput?.pipe(process.stdout, { end: false });
    handle.standardError?.pipe(process.stderr, { end: false });
    handle.standardInput?.end();
    return (await handle.wait()).exitCode;
  } finally { handle.dispose(); }
}
