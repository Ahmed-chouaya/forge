import { apiFetch } from "./session"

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
export type TeamBrief = { running: boolean; done: boolean; decisions: number; blocked: number; review: number; pausedReason: string | null; keys?: number }
export type Repo = { id: number; root: string; name: string; exists: boolean; stats: Stats | null; spend: Spend; team: TeamBrief | null; ship?: { level: "local" | "pr" | "main"; held?: string | null; slug?: string | null; deployText?: string | null } }
// Release (company C2a): a repository's ship policy and what forge did on GitHub.
export type Ship = { level: "local" | "pr" | "main"; base: string; ask: string[]; outsideTextLevel: "pr" | "local" | "main"; ci?: { wait: boolean; required: string[] }; deploys?: Deploy[] }
export type Deploy = { name: string; branch: string; healthUrl: string; environment: string; watchMinutes: number; alertAfter: number; auto: boolean }
export type DeployState = { name: string; branch: string; pushed: string | null; source: string | null; kind: string; since: number; liveAt: number | null; checked: number; fails: number; phase: "" | "waiting" | "watching" | "good" | "unknown" | "alert"; health: string; good: { source: string; at: number } | null; failed: string | null; want: { sha: string; kind: string; by: string; tries: number } | null; notice: string | null; offer: string | null; offerWarning: string | null; replace: string | null }
export type Pr = { number: number; url: string; branch: string; sha: string; job: string; task: string | null; title?: string; state: "open" | "merged_on_github" | "merged" | "closed"; mergedHead: string | null; opened: number; ci?: "" | "pending" | "green" | "reship" | "rework" | "owner" | "stop"; ciSince?: number; greenAt?: number; lastTry?: number; failedRuns?: number[]; why?: string | null; handoff?: "ci" | "rounds" | "ask" | null }
export type ShipStep = { id: string; at: number; kind: string; job: string | null; task: string | null; sha: string | null; branch: string | null; number: number | null; status: "started" | "done" | "failed" | "adopted"; note: string }
export type ShipState = { policy: Ship; held: string | null; waiting: { github: string | null; main: string | null; githubSha?: string | null }; followed: string | null; fetched: string | null; slug: string | null; localForgeCommits: number; prs: Pr[]; waitingMerged: number; acceptPreview: string | null; log: ShipStep[]; started: number; deploys: DeployState[]; newest: { sha: string; task: { id: string; title: string } | null } | null }
export type Raise = { ok: boolean; slug: string | null; create: string | null; commits: number; localOwn: number; localOther: string[]; localOtherCount: number; inProgress: number; problems: string[]; warnings: string[]; ci: string }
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
  verifier?: string
  evidence?: string[]
  screenshot?: string | null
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
  checks?: { name: string; format: string; ok: boolean; problems: number; ms: number; error?: string }[]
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
  model?: string | null
  runtime?: string
  tokens?: number
  team?: boolean
}
export type JobDiff = {
  isolated: boolean
  exists: boolean
  branch?: string
  baseBranch?: string
  committed?: string
  uncommitted?: string
  untracked?: number
  head?: string | null
  commits?: { sha: string; subject: string; when: string; author: string }[]
}
export type Step = Record<string, unknown>
export type Feature = { id: string; path: string | null; auth?: boolean; source?: string; skip?: string; steps?: Step[] }
export type CheckFormat = "oxlint" | "eslint" | "sarif" | "ruff" | "lines" | "exit"
export type Check = { name: string; command: string; format: CheckFormat; pattern?: string; ratchet?: boolean }
export type Verifier = { name: string; kind: "browser" } | { name: string; kind: "command"; command: string; server?: boolean }
export type Method = { gate: boolean; ratchet: boolean; requireVerification: boolean; requireEvidence: boolean; protectConfig: boolean; sparks: boolean; protect: string[] }
export type ForgeConfig = {
  version: 2
  checks: Check[]
  verifiers: Verifier[]
  method?: Partial<Method>
  dev?: { command: string; url: string; services?: { name: string; command: string }[] }
  features?: { discover?: "next-app-router" | null; trace?: "ts-imports" | null; aliases?: Record<string, string>; authGroups?: string[] }
  browser?: { auth?: { loginPath: string; emailEnv: string; passwordEnv: string }; viewports?: ("desktop" | "phone")[]; ignoreConsole?: string[] }
  concurrency?: number
  retries?: number
  rules?: Record<string, unknown>
  preset?: string
  agent?: { instructions?: string }
  worktree?: { setup?: string; teardown?: string; env?: Record<string, string>; copy?: string[] }
}
export type Preset = { name: string; description: string; checks: Check[]; files: string[]; install: string | null }
export type Rules = { rules: { name: string; on: boolean; level: string }[]; gate: boolean }
export type Debt = {
  now: number
  initial: number
  since: string
  byRule: { rule: string; count: number }[]
  topFiles: { file: string; count: number }[]
  trend: { at: string; debt: number }[]
} | null
export type Tracker = { url: string; tokenSet: boolean }
export type AppSettings = { permissionMode: "default" | "acceptEdits" | "bypassPermissions"; model: string; commit: boolean; notify: boolean; isolation: "worktree" | "inplace"; maxTaskUsd: number; dailyRepoUsd: number; maxTaskMinutes: number; stallMinutes: number; toolStallMinutes: number; maxTaskSteps: number; weeklyShare: number; fixReserve: number; sandboxPorts?: number[]; sandboxHome?: string[]; allowUnfenced?: boolean; projectsFolder?: string; neverShip?: string[]; chiefProjectsPerDay?: number; chiefTeamsPerDay?: number }
export type Leftover = { pid: number; start: number; cwd: string; cmd: string; rss: number }
export type Health = { forgeCli: string; claude: boolean; opencode: boolean; node: boolean; git: boolean; fence?: { ok: boolean; message: string }; claudeWeek: { used: number; resets: number; resetsText: string } | null }
export type GitInfo = { uncommitted: string; commits: { sha: string; subject: string; when: string; author: string }[] }

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, { ...init, headers: { "content-type": "application/json", "x-forge": "1", ...init?.headers } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `${res.status} ${res.statusText}`)
  return body as T
}

export const post = <T>(path: string, body: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body) })
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: "PUT", body: JSON.stringify(body) })
export const del = <T>(path: string) => api<T>(path, { method: "DELETE" })

export const evidenceUrl = (repo: number, run: string, feature: string, file: string) =>
  `/api/repos/${repo}/evidence/${encodeURIComponent(run)}/${encodeURIComponent(feature)}/${file}`

export type ModelOption = { ref: string; runtime: "claude" | "opencode"; label: string; free?: boolean }
export type Models = { lead: string; worker: string; verifier: string; reviewer: string }
export type TaskStatus = "todo" | "working" | "verifying" | "merging" | "review" | "done" | "blocked" | "cancelled"
export type Verdict = { at: number; by: string; pass: boolean; notes: string; job: string | null; attempt?: number }
export type TeamTask = {
  round?: unknown
  id: string
  title: string
  description: string
  acceptance: string[]
  deps: string[]
  kind: "agent" | "setup" | "plumbing"
  status: TaskStatus
  // Held: its failed units are red on main too; it waits for a setup-fix task without spending a try.
  held?: string[]
  // The units a setup-fix (plumbing) task owns.
  units?: string[]
  attempts: number
  workerJob: string | null
  verifyJob: string | null
  jobs: string[]
  verdicts: Verdict[]
  feedback: string | null
  replacedBy?: string | null
  awaitingLead?: boolean
  note?: string | null
  // Planned from outside text (an intake run): its source, such as "GitHub issues #12 #13".
  outside?: string | null
  // Above level local: its pull request is open on GitHub.
  pr?: number | null
  created: number
  finished: number | null
}
export type Attachment = { id: string; name: string; mime: string; size: number }
export type Said = {
  by: "owner" | "lead" | "forge" | "orchestrator" | "delegate" | "routine" | "chief-routine"
  text: string
  at: number
  files?: Attachment[]
  // Lead chat: a helper result's job, and the orchestrator chat a line came from.
  job?: { id: string; title: string; state: string; model: string | null }
  fromChat?: { id: string; title: string }
}
export type Decision = { id: string; question: string; why: string; options: string[]; answer: string | null; asked: number; answered: number | null; thread: Said[] }
export type Note = { at: number; text: string; job: string | null }
export type LiveJob = { status: Job["status"]; model: string | null; title: string; kind: string; last: string | null; started: number; ended: number | null }
export type Team = {
  repo: string
  brief: string
  running: boolean
  models: Models
  maxAgents: number
  autoMerge: boolean
  maxAttempts: number
  tasks: TeamTask[]
  reports: Note[]
  decisions: Decision[]
  events: Note[]
  leadJob: string | null
  leadRuns: number
  done: boolean
  created: number
  jobs: Record<string, LiveJob>
  costUsd: number
  tokens: number
  runningAgents: number
  pausedReason: string | null
  waitingFor: string[]
  chat: Said[]
  leadTyping: boolean
  helpers?: { id: string; title: string; model: string | null; last: string | null }[]
  reportRequested: boolean
  keys: KeyNeed[]
  // Outside text waiting for the lead to plan from it: only its source and size are served.
  intake?: { source: string; text: number; tries: number }[]
}
export type KeyNeed = { name: string; file: string; why: string; help: string; secret: boolean; asked: number; setAt: number | null; isSet: boolean; example?: string; pattern?: string }
export async function uploadFile(file: File): Promise<Attachment> {
  const res = await apiFetch(`/api/uploads?name=${encodeURIComponent(file.name || "pasted.png")}`, { method: "POST", body: file, headers: { "x-forge": "1", "content-type": "application/octet-stream" } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `${res.status} ${res.statusText}`)
  return body as Attachment
}

export const uploadUrl = (a: Attachment) => `/api/uploads/${a.id}/${encodeURIComponent(a.name)}`
export type ChatCard = {
  kind: "idea" | "research" | "researched" | "plan" | "lead" | "team" | "action" | "proposal" | "delegate" | "refused"
  id?: string
  repo: string
  repoName: string
  repoId: number | null
  idea: string | null
  title: string
  note: string
  status: string | null
  method?: string
  path?: string
  code?: number
  patch?: Record<string, unknown>
  before?: Record<string, unknown>
  state?: string
  // Open proposals: the patched keys' values now, and whether they changed since it was proposed.
  current?: Record<string, unknown>
  stale?: boolean
}
export type ChatMessage = { by: "owner" | "orchestrator" | "forge" | "delegate" | "routine"; text: string; at: number; cards: ChatCard[]; files?: Attachment[]; helperTurn?: boolean }
export type RunningHelper = { id: string; title: string; repoName: string; repoId: number | null; model: string | null; last: string | null }
export type Chat = { id: string; title: string; model: string; created: number; messages: ChatMessage[]; busy: boolean; last: string | null; helpers?: RunningHelper[] }
export type ChatSummary = { id: string; title: string; updated: number; busy: boolean }

export type Department = { id: string; name: string; purpose: string; enabled: boolean; repos: "all" | string[]; model: string; permission: "research" | "plan" }
export type Created = { id: string; at: number; kind: "project" | "repo" | "team" | "routine"; repo: string; name: string }
export type Company = {
  departments: Department[]
  created: Created[]
  // Each department's routines across projects (Schedule rows with nextRun).
  routines: Record<string, import("./views/Automations").Schedule[]>
  briefing: { text: string; at: number; thread: string } | null
}
