export type Rate = { runs: number; passed: number; rate: number | null }
export type Stats = {
  check: Rate
  verify: Rate
  reverts30d: { commits: number; reverts: number; rate: number }
  debt: { now: number; initial: number; since: string } | null
  lastRun: Run | null
  branch: string | null
  dirty: number
  initialized: boolean
  outdated: boolean
}
export type Spend = { today: number; week: number; dailyLimit: number; taskLimit: number }
export type Repo = { id: number; root: string; name: string; exists: boolean; stats: Stats | null; spend: Spend }
export type Violation = { file: string; line: number; rule: string; message: string }
export type FeatureResult = {
  id: string
  viewport: string
  ok: boolean
  status: number | null
  finalUrl: string
  ms: number
  problems: string[]
  warnings?: string[]
  flaky?: boolean
  consoleErrors: string[]
  pageErrors: string[]
  failedRequests: string[]
  video: string | null
}
export type Run = {
  id: string
  kind: "check" | "verify"
  at: string
  branch: string
  sha: string
  ok: boolean
  ms: number
  passed?: number
  failed?: number
  flaky?: number
  failedFeatures?: string[]
  results?: FeatureResult[]
  typecheck?: { ok: boolean; errors: number; output?: string }
  lint?: { ok: boolean; newCount: number; debt: number; initialDebt: number }
  newViolations?: Violation[]
}
export type Job = {
  id: string
  repo: string
  kind: string
  title: string
  status: "running" | "ok" | "failed" | "cancelled"
  started: number
  ended: number | null
  lines: string[]
  lineCount: number
  sessionId: string | null
  parent: string | null
  result: string | null
  costUsd: number | null
  review: string | null
  prompt: string | null
  worktree: string | null
  branch: string | null
  base: string | null
  baseBranch: string | null
  port: number | null
}
export type JobDiff = {
  isolated: boolean
  exists: boolean
  branch?: string
  baseBranch?: string
  committed?: string
  uncommitted?: string
  untracked?: number
  commits?: { sha: string; subject: string; when: string; author: string }[]
}
export type Step = Record<string, unknown>
export type Feature = { id: string; path: string | null; auth?: boolean; source?: string; skip?: string; steps?: Step[] }
export type ForgeConfig = {
  pack: string
  dev: { command: string; url: string }
  typecheck?: string
  lint: { paths: string[] }
  rules: { aliases?: Record<string, string>; serverOnly?: string[]; effectsAllowed?: string[]; timersAllowed?: string[]; commentsAllowed?: string[] }
  auth?: { loginPath: string; emailEnv: string; passwordEnv: string }
  viewports?: ("desktop" | "phone")[]
  ignoreConsole?: string[]
  agent?: { instructions?: string }
}
export type Rules = { rules: { name: string; on: boolean; level: string }[]; gate: boolean }
export type Debt = {
  now: number
  initial: number
  since: string
  byRule: { rule: string; count: number }[]
  topFiles: { file: string; count: number }[]
  trend: { at: string; debt: number }[]
} | null
export type AppSettings = { permissionMode: "default" | "acceptEdits" | "bypassPermissions"; model: string; commit: boolean; notify: boolean; isolation: "worktree" | "inplace"; maxTaskUsd: number; dailyRepoUsd: number }
export type Health = { forgeCli: string; claude: boolean; node: boolean; git: boolean }
export type GitInfo = { uncommitted: string; commits: { sha: string; subject: string; when: string; author: string }[] }

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", "x-forge": "1", ...init?.headers } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `${res.status} ${res.statusText}`)
  return body as T
}

export const post = <T>(path: string, body: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body) })
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: "PUT", body: JSON.stringify(body) })
export const del = <T>(path: string) => api<T>(path, { method: "DELETE" })

export const evidenceUrl = (repo: number, run: string, feature: string, file: string) =>
  `/api/repos/${repo}/evidence/${encodeURIComponent(run)}/${encodeURIComponent(feature)}/${file}`
