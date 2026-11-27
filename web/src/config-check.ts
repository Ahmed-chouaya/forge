export type DraftCheck = { name?: string; command?: string; format?: string; pattern?: string }
export type DraftVerifier = { name?: string; kind?: string; command?: string }
export type DraftConfig = { checks: DraftCheck[]; verifiers: DraftVerifier[]; dev?: { command?: unknown; url?: unknown } | null }

const FORMATS = ["oxlint", "eslint", "sarif", "ruff", "lines", "exit"]
const filled = (s: unknown) => typeof s === "string" && s.trim() !== ""

export function missing(config: DraftConfig): Record<string, string> {
  const out: Record<string, string> = {}
  const seen = new Set<string>()
  config.checks.forEach((c, i) => {
    const key = `check:${i}`
    if (!filled(c.name)) out[key] = "Needs a name"
    else if (seen.has(c.name!)) out[key] = `Another check is named ${c.name}`
    else if (!filled(c.command)) out[key] = "Needs a command"
    else if (!FORMATS.includes(c.format ?? "")) out[key] = "Pick how its output is read"
    else if (c.format === "lines" && !(c.pattern ?? "").includes("?<file>")) out[key] = "A lines check needs a pattern with a (?<file>…) group"
    if (filled(c.name)) seen.add(c.name!)
  })
  config.verifiers.forEach((v, i) => {
    const key = `verifier:${i}`
    const dev = config.dev ?? {}
    if (!filled(v.name)) out[key] = "Needs a name"
    else if (v.kind === "browser") {
      if (!(typeof dev.url === "string" && dev.url.startsWith("http")) || typeof dev.command !== "string") out[key] = "Set the dev server command and an http address first"
    } else if (v.kind === "command") {
      if (!filled(v.command)) out[key] = "Needs a command"
    } else out[key] = "Pick browser or command"
  })
  return out
}
