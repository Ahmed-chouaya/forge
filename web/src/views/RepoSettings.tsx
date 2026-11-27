import { useState } from "react"
import { Badge, Button, Card, Dialog, Input, Level, Select, SettingRow, Switch, Textarea, useSaveQueue } from "../pyre"
import { api, del, post, put, type Check, type CheckFormat, type ForgeConfig, type Method, type Models, type Preset, type Team, type Verifier } from "../api"
import { ModelPicker } from "../ui/ModelPicker"
import { usePoll } from "../hooks/usePoll"
import { ErrorNote, JobLog } from "../ui/bits"
import type { RepoProps } from "./RepoView"

const toLines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean)
const FORMATS: { value: CheckFormat; label: string }[] = [
  { value: "exit", label: "Pass/fail by exit code" },
  { value: "eslint", label: "ESLint JSON" },
  { value: "oxlint", label: "oxlint JSON" },
  { value: "ruff", label: "ruff JSON" },
  { value: "sarif", label: "SARIF (Semgrep, CodeQL, many others)" },
  { value: "lines", label: "One finding per line (pattern)" },
]

const METHOD_TEXT: { key: keyof Omit<Method, "protect">; label: string; off: string }[] = [
  { key: "gate", label: "Gate: agents cannot finish until the method is satisfied", off: "Agents can finish with failing checks and unverified work." },
  { key: "ratchet", label: "Ratchet: new problems fail; recorded debt may only go down", off: "New lint problems are reported but do not fail." },
  { key: "requireVerification", label: "Verification: every touched feature must pass its verifier", off: "Agents can finish without verifying what they changed." },
  { key: "requireEvidence", label: "Evidence: verifiers must leave something a human can review", off: "A verifier may pass without saving evidence." },
  { key: "protectConfig", label: "Protection: agents cannot change rules, checks, method, recorded debt or protected paths", off: "Agents could weaken the checks that judge them." },
]

function MethodCard({ repoId }: { repoId: number }) {
  const method = usePoll(() => api<Method>(`/api/repos/${repoId}/method`), 0, `method-${repoId}`)
  const [protect, setProtect] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const m = method.data
  const save = async (next: Method) => {
    setError(null)
    try {
      await put(`/api/repos/${repoId}/method`, next)
      setProtect(null)
      await method.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const loosened = m ? METHOD_TEXT.filter((t) => !m[t.key]) : []
  return (
    <Card title="Method" action={<Badge tone={loosened.length ? "danger" : "success"}>{loosened.length ? `${loosened.length} loosened` : "strict"}</Badge>}>
      <p className="text-xs text-muted">The method is the same for every repository and agents can never change it. As the owner you can loosen it here; every switch you turn off is shown on the agents' work.</p>
      {m && (
        <>
          <ul className="grid gap-3">
            {METHOD_TEXT.map((t) => (
              <li key={t.key} className="grid gap-1">
                <Switch checked={m[t.key]} onCheckedChange={(on) => void save({ ...m, [t.key]: on })} label={t.label} />
                {!m[t.key] && <span className="pl-13 text-xs text-danger">{t.off}</span>}
              </li>
            ))}
          </ul>
          <Textarea label="Protected paths (agents may not touch them at all)" rows={3} value={protect ?? (m.protect ?? []).join("\n")} onChange={(e) => setProtect(e.target.value)} hint="One glob per line, e.g. src/billing/** or migrations/**. Rule tasks cannot touch them either." />
          {protect !== null && <Button variant="secondary" size="sm" onClick={() => void save({ ...m, protect: toLines(protect) })}>Save protected paths</Button>}
        </>
      )}
      <ErrorNote error={error ?? method.error} />
    </Card>
  )
}

function ChecksEditor({ checks, onChange }: { checks: Check[]; onChange: (c: Check[]) => void }) {
  const set = (i: number, patch: Partial<Check>) => onChange(checks.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  return (
    <div className="grid gap-3">
      {checks.length === 0 && <p className="text-sm text-muted">No checks yet. Add the tools your team already uses: linters, type checkers, scripts.</p>}
      {checks.map((c, i) => (
        <div key={i} className="grid gap-3 border border-line bg-bg p-3">
          <div className="grid gap-3 md:grid-cols-[160px_1fr_240px]">
            <Input label="Name" value={c.name} onChange={(e) => set(i, { name: e.target.value })} />
            <Input label="Command" value={c.command} onChange={(e) => set(i, { command: e.target.value })} className="[&_input]:text-xs" />
            <Select label="Output" value={c.format} onChange={(e) => set(i, { format: e.target.value as CheckFormat })} options={FORMATS} />
          </div>
          {c.format === "lines" && <Input label="Pattern" value={c.pattern ?? ""} onChange={(e) => set(i, { pattern: e.target.value })} hint="A regular expression with named groups file, line, message and optionally rule." className="[&_input]:text-xs" />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {c.format !== "exit" ? <Switch checked={c.ratchet !== false} onCheckedChange={(on) => set(i, { ratchet: on })} label="Ratchet (record existing findings as debt; only new ones fail)" /> : <span className="text-xs text-muted">Fails when the command exits with an error.</span>}
            <Button variant="ghost" size="sm" onClick={() => onChange(checks.filter((_, j) => j !== i))}>Remove</Button>
          </div>
        </div>
      ))}
      <Button variant="ghost" size="sm" onClick={() => onChange([...checks, { name: `check-${checks.length + 1}`, command: "", format: "exit" }])}>Add a check</Button>
    </div>
  )
}

function VerifiersEditor({ verifiers, onChange }: { verifiers: Verifier[]; onChange: (v: Verifier[]) => void }) {
  const set = (i: number, next: Verifier) => onChange(verifiers.map((v, j) => (j === i ? next : v)))
  return (
    <div className="grid gap-3">
      {verifiers.length === 0 && <p className="text-sm text-muted">No verifiers yet. Agents cannot prove their work until there is one.</p>}
      {verifiers.map((v, i) => (
        <div key={i} className="grid gap-3 border border-line bg-bg p-3">
          <div className="grid gap-3 md:grid-cols-[160px_220px_1fr]">
            <Input label="Name" value={v.name} onChange={(e) => set(i, { ...v, name: e.target.value })} />
            <Select label="Kind" value={v.kind} onChange={(e) => set(i, e.target.value === "browser" ? { name: v.name, kind: "browser" } : { name: v.name, kind: "command", command: "" })} options={[{ value: "browser", label: "Browser" }, { value: "command", label: "Command" }]} />
            {v.kind === "command" ? <Input label="Command" value={v.command} onChange={(e) => set(i, { ...v, command: e.target.value })} className="[&_input]:text-xs" /> : <p className="self-end pb-2.5 text-xs text-muted">Opens each feature's page on the dev server, follows its steps, records video and screenshots, flags console errors and phone overflow.</p>}
          </div>
          {v.kind === "command" && <p className="text-xs text-muted">Gets FORGE_FEATURE_ID, FORGE_FEATURE (JSON), FORGE_EVIDENCE_DIR and FORGE_DEV_URL. Exit 0 passes. Save evidence (video, screenshots, terminal recordings, request/response logs) into FORGE_EVIDENCE_DIR.</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {v.kind === "command" ? <Switch checked={Boolean(v.server)} onCheckedChange={(on) => set(i, { ...v, server: on })} label="Start the dev server first" /> : <span />}
            <Button variant="ghost" size="sm" onClick={() => onChange(verifiers.filter((_, j) => j !== i))}>Remove</Button>
          </div>
        </div>
      ))}
      <Button variant="ghost" size="sm" onClick={() => onChange([...verifiers, { name: verifiers.length ? `verifier-${verifiers.length + 1}` : "browser", kind: verifiers.length ? "command" : "browser", ...(verifiers.length ? { command: "" } : {}) } as Verifier])}>Add a verifier</Button>
    </div>
  )
}

function Presets({ repoId, onApplied }: { repoId: number; onApplied: (job: string) => void }) {
  const presets = usePoll(() => api<Preset[]>("/api/presets"), 0, "presets")
  const [error, setError] = useState<string | null>(null)
  const apply = async (name: string) => {
    setError(null)
    try {
      const res = await post<{ job: string }>(`/api/repos/${repoId}/preset`, { name })
      onApplied(res.job)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Card title="Presets">
      <p className="text-xs text-muted">Optional starting points. Applying one copies its files and adds its checks; it never overwrites yours, and from then on the copy is yours to change.</p>
      <ul className="grid gap-3">
        {(presets.data ?? []).map((p) => (
          <li key={p.name} className="grid gap-2 border border-line bg-bg p-3">
            <span className="text-sm font-bold">{p.name}</span>
            <span className="text-xs text-muted">{p.description}</span>
            {p.files.length > 0 && <span className="text-xs text-muted">Copies {p.files.join(", ")}{p.install ? ` · installs: ${p.install}` : ""}</span>}
            <Button variant="ghost" size="sm" onClick={() => void apply(p.name)}>Copy into this repository</Button>
          </li>
        ))}
      </ul>
      <ErrorNote error={error ?? presets.error} />
    </Card>
  )
}

const ROLES: { key: keyof Models; name: string; help: string }[] = [
  { key: "lead", name: "Lead", help: "Plans, reports to you, asks only real decisions." },
  { key: "worker", name: "Workers", help: "Build one task each, in their own worktree." },
  { key: "verifier", name: "Verifier", help: "Checks each task independently. Read-only." },
]

function TeamCard({ repoId }: { repoId: number }) {
  const data = usePoll(() => api<{ team: Team | null }>(`/api/repos/${repoId}/team`), 5000, `team-settings-${repoId}`)
  const { run, note } = useSaveQueue()
  const [local, setLocal] = useState<Partial<Pick<Team, "models" | "maxAgents" | "autoMerge">>>({})
  const [brief, setBrief] = useState<string | null>(null)
  const [briefError, setBriefError] = useState<string | null>(null)
  const team = data.data?.team
  if (!team) return null
  const t = { ...team, ...local }
  const url = `/api/repos/${repoId}/team`
  const failed = () => { setLocal({}); void data.reload() }
  const done = () => { setLocal({}); void data.reload() }
  const setRole = (role: keyof Models, ref: string) => {
    setLocal((l) => ({ ...l, models: { ...t.models, [role]: ref } }))
    void run(`model-${role}`, async () => {
      const fresh = await api<{ team: Team | null }>(url)
      await put(url, { models: { ...(fresh.team?.models ?? t.models), [role]: ref } })
      done()
    }, failed)
  }
  const patch = (field: "maxAgents" | "autoMerge", value: number | boolean) => {
    setLocal((l) => ({ ...l, [field]: value }))
    void run(field, async () => { await put(url, { [field]: value }); done() }, failed)
  }
  const saveBrief = async () => {
    setBriefError(null)
    try {
      await put(url, { brief })
      setBrief(null)
      void data.reload()
    } catch (e) {
      setBriefError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Card flush title="Team" action={<span className="text-label text-muted">switch models any time; work keeps going</span>}>
      {ROLES.map((r) => (
        <SettingRow key={r.key} name={r.name} help={r.help} aside={note(`model-${r.key}`)}>
          <ModelPicker value={t.models[r.key]} onChange={(ref) => setRole(r.key, ref)} label={undefined} />
        </SettingRow>
      ))}
      <SettingRow name="Agents at once" help="How many agents work at the same time." aside={note("maxAgents") ?? <span className="text-ink">{t.maxAgents}</span>}>
        <Level label="Agents at once" steps={8} value={t.maxAgents - 1} onChange={(v) => patch("maxAgents", v + 1)} ends={["1", "8"]} valueText={`${t.maxAgents} agents`} />
      </SettingRow>
      <SettingRow name="Merge on its own" help="After the verifier and forge's gate pass." aside={note("autoMerge")}>
        <Switch label="Merge on its own" labelHidden checked={t.autoMerge} onCheckedChange={(v) => patch("autoMerge", v)} />
      </SettingRow>
      <SettingRow name="Brief" help="What the team builds. Changing it makes the lead plan again." aside={<Button size="sm" variant="secondary" onClick={() => setBrief(team.brief)}>Edit brief</Button>}>
        <p className="line-clamp-2 text-muted">{team.brief}</p>
      </SettingRow>
      <Dialog open={brief !== null} onClose={() => setBrief(null)} title="Edit the brief" wide>
        <div className="grid gap-4">
          <Textarea label="Brief" rows={12} value={brief ?? ""} onChange={(e) => setBrief(e.target.value)} hint="Saving makes the lead plan again from the new brief." />
          <ErrorNote error={briefError} />
          <div className="flex gap-2">
            <Button disabled={(brief ?? "").trim().length < 20 || brief === team.brief} onClick={() => void saveBrief()}>Save brief</Button>
            <Button variant="ghost" onClick={() => setBrief(null)}>Keep the old one</Button>
          </div>
        </div>
      </Dialog>
    </Card>
  )
}

export function RepoSettings({ repo, reload }: RepoProps) {
  const config = usePoll(() => (repo.stats?.initialized ? api<ForgeConfig>(`/api/repos/${repo.id}/config`) : Promise.resolve(null)), 0, `config-${repo.id}`)
  const [draft, setDraft] = useState<ForgeConfig | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const c = draft ?? config.data
  const dirty = draft !== null
  const edit = (next: ForgeConfig) => { setDraft(next); setSaved(false) }
  const save = async () => {
    if (!draft) return
    setError(null)
    try {
      await put(`/api/repos/${repo.id}/config`, draft)
      setDraft(null)
      setSaved(true)
      await config.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const remove = async () => {
    await del(`/api/repos/${repo.id}`)
    reload()
    location.hash = "#/"
  }
  const update = async () => {
    const res = await post<{ job: string }>(`/api/repos/${repo.id}/jobs`, { kind: "init" })
    setJobId(res.job)
  }
  const legacy = c && (c as { version?: number }).version !== 2
  const viewports = c?.browser?.viewports ?? ["desktop"]
  const hasBrowser = Boolean(c?.verifiers.some((v) => v.kind === "browser"))
  const setViewport = (v: "desktop" | "phone", on: boolean) => {
    if (!c) return
    const next = on ? [...new Set([...viewports, v])] : viewports.filter((x) => x !== v)
    edit({ ...c, browser: { ...c.browser, viewports: next.length ? next : ["desktop"] } })
  }
  const auth = c?.browser?.auth ?? { loginPath: "/login", emailEnv: "TEST_USER_EMAIL", passwordEnv: "TEST_USER_PASSWORD" }
  const envLines = Object.entries(c?.worktree?.env ?? {}).map(([k, v]) => `${k}=${v}`).join("\n")

  return (
    <div className="grid max-w-5xl gap-6">
      {repo.stats?.initialized && <MethodCard repoId={repo.id} />}
      {repo.team && <TeamCard repoId={repo.id} />}
      {legacy && (
        <Card title="Upgrade needed">
          <p className="text-sm text-muted">This repository's forge.json is in the old format. Update the forge setup below: your checks, rules and settings are kept.</p>
        </Card>
      )}
      {c && !legacy && (
        <form className="grid gap-6" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <Card title="Checks" action={<span className="text-xs text-muted">your tools, your rules</span>}>
            <ChecksEditor checks={c.checks} onChange={(checks) => edit({ ...c, checks })} />
          </Card>
          <Card title="Verifiers" action={<span className="text-xs text-muted">how agents prove their work</span>}>
            <VerifiersEditor verifiers={c.verifiers} onChange={(verifiers) => edit({ ...c, verifiers })} />
          </Card>
          <Card title="Dev server and features">
            <div className="grid gap-4 md:grid-cols-2">
              <Input label="Dev server command" value={c.dev?.command ?? ""} onChange={(e) => edit({ ...c, dev: { command: e.target.value, url: c.dev?.url ?? "" } })} hint="Empty if the app has no dev server." />
              <Input label="Dev server URL" value={c.dev?.url ?? ""} onChange={(e) => edit({ ...c, dev: { command: c.dev?.command ?? "", url: e.target.value } })} hint="Give every checkout its own port." />
              <Select label="Find features automatically" value={c.features?.discover ?? ""} onChange={(e) => edit({ ...c, features: { ...c.features, discover: (e.target.value || null) as "next-app-router" | null } })} options={[{ value: "", label: "No, I list them in features.json" }, { value: "next-app-router", label: "Next.js app router pages" }]} />
              <Select label="Which features a change touches" value={c.features?.trace ?? ""} onChange={(e) => edit({ ...c, features: { ...c.features, trace: (e.target.value || null) as "ts-imports" | null } })} options={[{ value: "", label: "Files listed on each feature" }, { value: "ts-imports", label: "Follow TypeScript/JavaScript imports" }]} />
            </div>
          </Card>
          {hasBrowser && (
            <Card title="Browser verifier">
              <div className="flex flex-wrap gap-6">
                <Switch checked={viewports.includes("desktop")} onCheckedChange={(on) => setViewport("desktop", on)} label="Desktop" />
                <Switch checked={viewports.includes("phone")} onCheckedChange={(on) => setViewport("phone", on)} label="Phone (fails on sideways overflow)" />
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <Input label="Login path" value={auth.loginPath} onChange={(e) => edit({ ...c, browser: { ...c.browser, auth: { ...auth, loginPath: e.target.value } } })} />
                <Input label="Email variable" value={auth.emailEnv} onChange={(e) => edit({ ...c, browser: { ...c.browser, auth: { ...auth, emailEnv: e.target.value } } })} />
                <Input label="Password variable" value={auth.passwordEnv} onChange={(e) => edit({ ...c, browser: { ...c.browser, auth: { ...auth, passwordEnv: e.target.value } } })} />
              </div>
              <Textarea label="Ignore console errors" rows={2} value={(c.browser?.ignoreConsole ?? []).join("\n")} onChange={(e) => edit({ ...c, browser: { ...c.browser, ignoreConsole: toLines(e.target.value) } })} hint="Regular expressions for third-party noise, one per line." />
            </Card>
          )}
          <Card title="Agents">
            <Textarea label="Instructions for every agent task" rows={4} value={c.agent?.instructions ?? ""} onChange={(e) => edit({ ...c, agent: { ...c.agent, instructions: e.target.value } })} hint="Added to every task here; they override conflicting rules in AGENTS.md or CLAUDE.md." />
            <div className="grid gap-4 md:grid-cols-2">
              <Input label="Worktree setup command" value={c.worktree?.setup ?? ""} onChange={(e) => edit({ ...c, worktree: { ...c.worktree, setup: e.target.value } })} hint="Runs in each new task worktree (FORGE_TASK, FORGE_WORKTREE, FORGE_DEV_PORT), e.g. create a database copy." className="[&_input]:text-xs" />
              <Input label="Worktree teardown command" value={c.worktree?.teardown ?? ""} onChange={(e) => edit({ ...c, worktree: { ...c.worktree, teardown: e.target.value } })} hint="Runs when a task is merged or discarded." className="[&_input]:text-xs" />
              <Textarea label="Extra variables for agents" rows={2} value={envLines} onChange={(e) => edit({ ...c, worktree: { ...c.worktree, env: Object.fromEntries(toLines(e.target.value).map((l) => [l.split("=")[0]!.trim(), l.slice(l.indexOf("=") + 1).trim()]).filter(([k]) => k)) } })} hint="KEY=value per line; {port} and {task} are filled in, e.g. E2E_PORT={port}." className="md:col-span-2" />
            </div>
          </Card>
          <ErrorNote error={error ?? config.error} />
          <div className="flex items-center gap-3">
            <Button type="submit" lit={dirty} disabled={!dirty}>Save settings</Button>
            {saved && <span role="status" className="text-sm text-success">Saved</span>}
            {dirty && <Button variant="ghost" onClick={() => setDraft(null)}>Discard</Button>}
          </div>
        </form>
      )}
      {c && !legacy && <Presets repoId={repo.id} onApplied={(job) => { setJobId(job); void config.reload() }} />}
      <Card title="Maintenance">
        <p className="text-sm text-muted">Update brings this repository's forge setup to the current version (format, agent skill, missing features). Your checks, rules, method, features and debt are kept.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void update()}>Update forge setup</Button>
          {!confirmRemove ? (
            <Button variant="ghost" onClick={() => setConfirmRemove(true)}>Remove from forge</Button>
          ) : (
            <>
              <Button variant="ghost" className="text-danger" onClick={() => void remove()}>Yes, remove {repo.name}</Button>
              <Button variant="ghost" onClick={() => setConfirmRemove(false)}>Keep it</Button>
            </>
          )}
        </div>
        <p className="text-xs text-muted">Removing only unregisters the repository here. Nothing in the repository is deleted.</p>
        {jobId && <JobLog id={jobId} height="h-48" onDone={() => { void config.reload(); reload() }} />}
      </Card>
    </div>
  )
}

