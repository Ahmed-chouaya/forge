export type FenceOptions = { cwd: string; evidence?: string; inbound?: number; toHost?: number };

export function fencedShell(command: string, opts: FenceOptions, wrap = process.env.FORGE_WRAP): [string, string[]] {
  if (!wrap) return ["sh", ["-c", command]];
  const args = ["wrap", "--cwd", opts.cwd];
  if (opts.evidence) args.push("--evidence", opts.evidence);
  if (opts.inbound) args.push("--inbound", String(opts.inbound));
  if (opts.toHost) args.push("--to-host", String(opts.toHost));
  return [wrap, [...args, "--", "sh", "-c", command]];
}

export const portOf = (url: string | undefined): number | undefined => {
  if (!url) return undefined;
  const u = new URL(url);
  return Number(u.port || (u.protocol === "https:" ? 443 : 80));
};
