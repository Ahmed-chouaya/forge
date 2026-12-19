import { useRef, useState, type ReactNode } from "react"
import { Badge, Button, Card, Dialog, ErrorNote, Input, Level, List, ListRow, Select, SettingRow, Switch, Textarea, useSaveQueue } from "../pyre"
import { api, del, post, put, type Check, type CheckFormat, type ForgeConfig, type Method, type Models, type Preset, type Team, type Verifier } from "../api"
import { usePoll } from "../hooks/usePoll"
import { JobLog } from "../ui/JobLog"
import { ModelPicker } from "../ui/ModelPicker"
import { missing } from "../config-check"
import type { RepoProps } from "./RepoView"

const toLines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean)
const FORMATS: { value: CheckFormat; label: string }[] = [
  { value: "exit", label: "Pass or fail by exit code" },
  { value: "eslint", label: "ESLint JSON" },
  { value: "oxlint", label: "oxlint JSON" },
  { value: "ruff", label: "ruff JSON" },
  { value: "sarif", label: "SARIF (Semgrep, CodeQL, many others)" },
  { value: "lines", label: "One finding per line (pattern)" },
]

const METHOD_TEXT: { key: keyof Omit<Method, "protect">; name: string; help: string; off: string }[] = [
  { key: "gate", name: "Gate", help: "Agents cannot finish until checks and verification pass.", off: "Agents can finish with failing checks and unverified work." },
  { key: "ratchet", name: "Ratchet", help: "New problems fail; recorded debt may only go down.", off: "New lint problems will be reported but will no longer fail. Agents can finish with more debt than before." },
  { key: "requireVerification", name: "Verification", help: "Every touched feature must pass its verifier.", off: "Agents can finish without verifying what they changed." },
  { key: "requireEvidence", name: "Evidence", help: "Verifiers must leave something you can review.", off: "A verifier may pass without saving evidence." },
  { key: "sparks", name: "Spark review", help: "Fresh reviewers check each team task's diff before it merges; a Judge confirms what they find.", off: "Team tasks merge after the verifier alone." },
  { key: "protectConfig", name: "Protection", help: "Agents cannot change rules, checks, the method, recorded debt or protected paths.", off: "Agents could weaken the checks that judge them." },
]

type Loosen = { title: string; text: string; confirm: string; go: () => void }

function LoosenDialog({ ask, onClose }: { ask: Loosen | null; onClose: () => void }) {
  return (
    <Dialog open={ask !== null} onClose={onClose} title="Loosen the method?">
      {ask && (
        <div className="grid gap-4">
          <p className="text-title">{ask.title}</p>
          <p className="text-muted">{ask.text}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={onClose}>Keep it</Button>
            <Button variant="secondary" className="border-danger/60 text-danger" onClick={() => { ask.go(); onClose() }}>{ask.confirm}</Button>
          </div>
        </div>
      )}
    </Dialog>
  )
}

function MethodCard({ repoId, repoName }: { repoId: number; repoName: string }) {
  const url = `/api/repos/${repoId}/method`
  const method = usePoll(() => api<Method>(url), 0, `method-${repoId}`)
  const { run, note } = useSaveQueue()
  const [local, setLocal] = useState<Partial<Method>>({})
  const [protect, setProtect] = useState<string | null>(null)
  const [ask, setAsk] = useState<Loosen | null>(null)
  if (!method.data) return <ErrorNote error={method.error} />
  const m = { ...method.data, ...local }
  const drop = (field: keyof Method) => setLocal((l) => { const r = { ...l }; delete r[field]; return r })
  const save = (field: keyof Method, value: Method[keyof Method]) => {
    setLocal((l) => ({ ...l, [field]: value }))
    void run(field, async () => {
      const latest = await api<Method>(url)
      await put(url, { ...latest, [field]: value })
      await method.reload()
      drop(field)
    }, () => { drop(field); if (field === "protect") setProtect(null); void method.reload() })
  }
  const flip = (t: (typeof METHOD_TEXT)[number], on: boolean) => (on ? save(t.key, true) : setAsk({ title: `Turn off the ${t.name.toLowerCase()} for ${repoName}?`, text: `${t.off} Every agent task will show that the ${t.name.toLowerCase()} is off.`, confirm: `Turn off the ${t.name.toLowerCase()}`, go: () => save(t.key, false) }))
  const saveProtect = () => {
    if (protect === null) return
    const next = toLines(protect)
    const gone = (method.data?.protect ?? []).filter((g) => !next.includes(g))
    if (!gone.length) return save("protect", next)
    setAsk({ title: `Stop protecting ${gone.join(", ")}?`, text: "Agents will be able to change these paths.", confirm: "Stop protecting them", go: () => save("protect", next) })
  }
  const loosened = METHOD_TEXT.filter((t) => !m[t.key])
  return (
    <Card flush title="The method" action={<Badge tone={loosened.length ? "danger" : "success"}>{loosened.length ? `${loosened.length} loosened` : "strict"}</Badge>}>
      {METHOD_TEXT.map((t) => (
        <SettingRow key={t.key} name={t.name} help={m[t.key] ? t.help : <span className="text-danger">{t.off}</span>} aside={note(t.key)}>
          <Switch label={t.name} labelHidden checked={m[t.key]} onCheckedChange={(on) => flip(t, on)} />
        </SettingRow>
      ))}
      <SettingRow name="Protected paths" help="Agents may not touch them at all. One glob per line; saves when you leave the field." aside={note("protect")}>
        <Textarea label="Protected paths" rows={3} value={protect ?? (m.protect ?? []).join("\n")} onChange={(e) => setProtect(e.target.value)} onBlur={saveProtect} placeholder="src/billing/**" />
      </SettingRow>
      <LoosenDialog ask={ask} onClose={() => { setAsk(null); setProtect(null) }} />
    </Card>
  )
}

function ChecksEditor({ checks, notes, saved, onChange }: { checks: Check[]; notes: Record<string, string>; saved: ReactNode; onChange: (c: Check[], now: boolean) => void }) {
  const set = (i: number, patch: Partial<Check>, now: boolean) => onChange(checks.map((c, j) => (j === i ? { ...c, ...patch } : c)), now)
  return (
    <div className="grid gap-3">
      {checks.length === 0 && <p className="text-muted">No checks yet. Add the tools your team already uses: linters, type checkers, scripts.</p>}
      {checks.map((c, i) => (
        <div key={i} className="grid gap-3 rounded-lg border border-line bg-bg p-3">
          <div className="grid gap-3 md:grid-cols-[160px_1fr_240px]">
            <Input label="Name" value={c.name} onChange={(e) => set(i, { name: e.target.value }, false)} onBlur={() => onChange(checks, true)} />
            <Input label="Command" value={c.command} onChange={(e) => set(i, { command: e.target.value }, false)} onBlur={() => onChange(checks, true)} />
            <Select label="Output" value={c.format} onChange={(e) => set(i, { format: e.target.value as CheckFormat }, true)} options={FORMATS} />
          </div>
          {c.format === "lines" && <Input label="Pattern" value={c.pattern ?? ""} onChange={(e) => set(i, { pattern: e.target.value }, false)} onBlur={() => onChange(checks, true)} hint="A regular expression with named groups file, line, message and optionally rule." />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {c.format !== "exit" ? <Switch checked={c.ratchet !== false} onCheckedChange={(on) => set(i, { ratchet: on }, true)} label="Ratchet (record existing findings as debt; only new ones fail)" /> : <span className="text-label text-muted">Fails when the command exits with an error.</span>}
            <span className="flex items-center gap-3">
              {notes[`check:${i}`] ? <span role="status" className="text-label text-spark">Not saved yet: {notes[`check:${i}`]}</span> : null}
              <Button variant="ghost" size="sm" onClick={() => onChange(checks.filter((_, j) => j !== i), true)}>Remove</Button>
            </span>
          </div>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button className="justify-self-start" variant="ghost" size="sm" onClick={() => onChange([...checks, { name: "", command: "", format: "exit" }], false)}>Add a check</Button>
        {saved}
      </div>
    </div>
  )
}

function VerifiersEditor({ verifiers, notes, saved, onChange }: { verifiers: Verifier[]; notes: Record<string, string>; saved: ReactNode; onChange: (v: Verifier[], now: boolean) => void }) {
  const set = (i: number, next: Verifier, now: boolean) => onChange(verifiers.map((v, j) => (j === i ? next : v)), now)
  return (
    <div className="grid gap-3">
      {verifiers.length === 0 && <p className="text-muted">No verifiers yet. Agents cannot prove their work until there is one.</p>}
      {verifiers.map((v, i) => (
        <div key={i} className="grid gap-3 rounded-lg border border-line bg-bg p-3">
          <div className="grid gap-3 md:grid-cols-[160px_220px_1fr]">
            <Input label="Name" value={v.name} onChange={(e) => set(i, { ...v, name: e.target.value }, false)} onBlur={() => onChange(verifiers, true)} />
            <Select label="Kind" value={v.kind} onChange={(e) => set(i, e.target.value === "browser" ? { name: v.name, kind: "browser" } : { name: v.name, kind: "command", command: "" }, true)} options={[{ value: "browser", label: "Browser" }, { value: "command", label: "Command" }]} />
            {v.kind === "command" ? <Input label="Command" value={v.command} onChange={(e) => set(i, { ...v, command: e.target.value }, false)} onBlur={() => onChange(verifiers, true)} /> : <p className="self-end pb-2.5 text-label text-muted">Opens each feature's page on the dev server, follows its steps, records video and screenshots, flags console errors and phone overflow.</p>}
          </div>
          {v.kind === "command" && <p className="text-label text-muted">Gets FORGE_FEATURE_ID, FORGE_FEATURE (JSON), FORGE_EVIDENCE_DIR and FORGE_DEV_URL. Exit 0 passes. Save evidence (video, screenshots, terminal recordings, request and response logs) into FORGE_EVIDENCE_DIR.</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {v.kind === "command" ? <Switch checked={Boolean(v.server)} onCheckedChange={(on) => set(i, { ...v, server: on }, true)} label="Start the dev server first" /> : <span />}
            <span className="flex items-center gap-3">
              {notes[`verifier:${i}`] ? <span role="status" className="text-label text-spark">Not saved yet: {notes[`verifier:${i}`]}</span> : null}
              <Button variant="ghost" size="sm" onClick={() => onChange(verifiers.filter((_, j) => j !== i), true)}>Remove</Button>
            </span>
          </div>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => onChange([...verifiers, (verifiers.length ? { name: "", kind: "command", command: "" } : { name: "browser", kind: "browser" }) as Verifier], false)}>Add a verifier</Button>
        {saved}
      </div>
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
      <p className="text-muted">Optional starting points. Applying one copies its files and adds its checks; it never overwrites yours, and from then on the copy is yours to change.</p>
      <List label="Presets">
        {(presets.data ?? []).map((p) => <ListRow key={p.name} title={p.name} meta={[p.description, p.files.length ? `copies ${p.files.join(", ")}` : null, p.install ? `installs ${p.install}` : null].filter(Boolean).join(". ")} actions={<Button variant="ghost" size="sm" onClick={() => void apply(p.name)}>Copy into this repository</Button>} />)}
      </List>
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
  const drop = (field: keyof typeof local) => setLocal((l) => { const r = { ...l }; delete r[field]; return r })
  const failed = (field: keyof typeof local) => () => { drop(field); void data.reload() }
  const done = async (field: keyof typeof local) => { await data.reload(); drop(field) }
  const setRole = (role: keyof Models, ref: string) => {
    setLocal((l) => ({ ...l, models: { ...t.models, [role]: ref } }))
    void run(`model-${role}`, async () => {
      const fresh = await api<{ team: Team | null }>(url)
      await put(url, { models: { ...(fresh.team?.models ?? t.models), [role]: ref } })
      await done("models")
    }, failed("models"))
  }
  const patch = (field: "maxAgents" | "autoMerge", value: number | boolean) => {
    setLocal((l) => ({ ...l, [field]: value }))
    void run(field, async () => { await put(url, { [field]: value }); await done(field) }, failed(field))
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
  const url = `/api/repos/${repo.id}/config`
  const config = usePoll(() => (repo.stats?.initialized ? api<ForgeConfig>(url) : Promise.resolve(null)), 0, `config-${repo.id}`)
  const [draft, setDraft] = useState<ForgeConfig | null>(null)
  const latest = useRef<ForgeConfig | null>(null)
  const { run, note } = useSaveQueue()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const c = draft ?? config.data
  latest.current = c
  const gaps = c ? missing(c) : {}
  const [ask, setAsk] = useState<Loosen | null>(null)
  const persist = (key: keyof ForgeConfig) => {
    const cur = latest.current
    if (!cur) return
    const holes = missing(cur)
    const value = key === "checks" ? cur.checks.filter((_, i) => !holes[`check:${i}`]) : key === "verifiers" ? cur.verifiers.filter((_, i) => !holes[`verifier:${i}`]) : cur[key]
    void run(key, async () => {
      const fresh = await api<ForgeConfig>(url)
      await put(url, { ...fresh, [key]: value })
    }, () => {
      setDraft((d) => (d && config.data ? { ...d, [key]: config.data[key] } : d))
      void config.reload()
    })
  }
  const loosening = (key: keyof ForgeConfig, next: ForgeConfig): Omit<Loosen, "go"> | null => {
    const saved = config.data
    if (!saved) return null
    if (key === "checks") {
      const gone = saved.checks.filter((s) => !next.checks.some((n) => n.name === s.name))
      if (gone.length) return { title: `Remove the ${gone.map((g) => g.name).join(", ")} check?`, text: "Agents will no longer have to pass it.", confirm: "Remove the check" }
      const unratcheted = next.checks.filter((n) => n.format !== "exit" && n.ratchet === false && saved.checks.some((s) => s.name === n.name && s.ratchet !== false))
      if (unratcheted.length) return { title: `Turn off the ratchet for ${unratcheted.map((u) => u.name).join(", ")}?`, text: "Every finding will fail instead of only new ones, or the recorded debt stops protecting you. Agents will see the change.", confirm: "Turn off the ratchet" }
    }
    if (key === "verifiers") {
      const gone = saved.verifiers.filter((s) => !next.verifiers.some((n) => n.name === s.name))
      if (gone.length) return { title: `Remove the ${gone.map((g) => g.name).join(", ")} verifier?`, text: "Agents will no longer have to prove their work with it.", confirm: "Remove the verifier" }
    }
    return null
  }
  const edit = (key: keyof ForgeConfig, next: ForgeConfig, now: boolean) => {
    const risk = now ? loosening(key, next) : null
    if (risk) return setAsk({ ...risk, go: () => { setDraft(next); latest.current = next; persist(key) } })
    setDraft(next)
    latest.current = next
    if (now) persist(key)
  }
  const blur = (key: keyof ForgeConfig) => () => persist(key)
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
    edit("browser", { ...c, browser: { ...c.browser, viewports: next.length ? next : ["desktop"] } }, true)
  }
  const auth = c?.browser?.auth ?? { loginPath: "/login", emailEnv: "TEST_USER_EMAIL", passwordEnv: "TEST_USER_PASSWORD" }
  const envLines = Object.entries(c?.worktree?.env ?? {}).map(([k, v]) => `${k}=${v}`).join("\n")

  return (
    <div className="grid max-w-5xl gap-6">
      <p className="text-muted">Every setting saves when you change it. Text saves when you leave the field. Anything that loosens what agents must pass asks first.</p>
      <LoosenDialog ask={ask} onClose={() => setAsk(null)} />
      {repo.stats?.initialized && <MethodCard repoId={repo.id} repoName={repo.name} />}
      {repo.team && <TeamCard repoId={repo.id} />}
      {legacy && (
        <Card title="Upgrade needed">
          <p className="text-muted">This repository's forge.json is in the old format. Update the forge setup below: your checks, rules and settings are kept.</p>
        </Card>
      )}
      {c && !legacy && (
        <>
          <Card title="Checks" action={<span className="text-label text-muted">your tools, your rules</span>}>
            <ChecksEditor checks={c.checks} notes={gaps} saved={note("checks")} onChange={(checks, now) => edit("checks", { ...c, checks }, now)} />
          </Card>
          <Card title="Verifiers" action={<span className="text-label text-muted">how agents prove their work</span>}>
            <VerifiersEditor verifiers={c.verifiers} notes={gaps} saved={note("verifiers")} onChange={(verifiers, now) => edit("verifiers", { ...c, verifiers }, now)} />
          </Card>
          <Card flush title="Dev server and features">
            <SettingRow name="Dev server command" help="Empty if the app has no dev server." aside={note("dev")}>
              <Input label="Dev server command" value={c.dev?.command ?? ""} onChange={(e) => edit("dev", { ...c, dev: { ...c.dev, command: e.target.value, url: c.dev?.url ?? "" } }, false)} onBlur={blur("dev")} />
            </SettingRow>
            <SettingRow name="Dev server address" help="Give every checkout its own port.">
              <Input label="Dev server URL" value={c.dev?.url ?? ""} onChange={(e) => edit("dev", { ...c, dev: { ...c.dev, command: c.dev?.command ?? "", url: e.target.value } }, false)} onBlur={blur("dev")} />
            </SettingRow>
            <SettingRow name="Find features automatically" aside={note("features")}>
              <Select label="Find features automatically" value={c.features?.discover ?? ""} onChange={(e) => edit("features", { ...c, features: { ...c.features, discover: (e.target.value || null) as "next-app-router" | null } }, true)} options={[{ value: "", label: "No, I list them in features.json" }, { value: "next-app-router", label: "Next.js app router pages" }]} />
            </SettingRow>
            <SettingRow name="Which features a change touches">
              <Select label="Which features a change touches" value={c.features?.trace ?? ""} onChange={(e) => edit("features", { ...c, features: { ...c.features, trace: (e.target.value || null) as "ts-imports" | null } }, true)} options={[{ value: "", label: "Files listed on each feature" }, { value: "ts-imports", label: "Follow TypeScript and JavaScript imports" }]} />
            </SettingRow>
          </Card>
          {hasBrowser && (
            <Card flush title="Browser checks">
              <SettingRow name="Desktop" help="Verify at desktop width." aside={note("browser")}>
                <Switch label="Desktop" labelHidden checked={viewports.includes("desktop")} onCheckedChange={(on) => setViewport("desktop", on)} />
              </SettingRow>
              <SettingRow name="Phone checks" help="Also verify at phone width; sideways overflow fails.">
                <Switch label="Phone checks" labelHidden checked={viewports.includes("phone")} onCheckedChange={(on) => setViewport("phone", on)} />
              </SettingRow>
              <SettingRow name="Sign-in" help="Where the test user signs in, and the variables holding its email and password.">
                <div className="grid gap-3 md:grid-cols-3">
                  <Input label="Login path" value={auth.loginPath} onChange={(e) => edit("browser", { ...c, browser: { ...c.browser, auth: { ...auth, loginPath: e.target.value } } }, false)} onBlur={blur("browser")} />
                  <Input label="Email variable" value={auth.emailEnv} onChange={(e) => edit("browser", { ...c, browser: { ...c.browser, auth: { ...auth, emailEnv: e.target.value } } }, false)} onBlur={blur("browser")} />
                  <Input label="Password variable" value={auth.passwordEnv} onChange={(e) => edit("browser", { ...c, browser: { ...c.browser, auth: { ...auth, passwordEnv: e.target.value } } }, false)} onBlur={blur("browser")} />
                </div>
              </SettingRow>
              <SettingRow name="Ignore console errors" help="Regular expressions for third-party noise, one per line.">
                <Textarea label="Ignore console errors" rows={2} value={(c.browser?.ignoreConsole ?? []).join("\n")} onChange={(e) => edit("browser", { ...c, browser: { ...c.browser, ignoreConsole: toLines(e.target.value) } }, false)} onBlur={blur("browser")} />
              </SettingRow>
            </Card>
          )}
          <Card flush title="Agents in this repository">
            <SettingRow name="Instructions for every task" help="Added to every task here; they override conflicting rules in AGENTS.md or CLAUDE.md." aside={note("agent")}>
              <Textarea label="Instructions for every agent task" rows={4} value={c.agent?.instructions ?? ""} onChange={(e) => edit("agent", { ...c, agent: { ...c.agent, instructions: e.target.value } }, false)} onBlur={blur("agent")} />
            </SettingRow>
            <SettingRow name="Worktree setup" help="Runs in each new task worktree (FORGE_TASK, FORGE_WORKTREE, FORGE_DEV_PORT), for example to create a database copy." aside={note("worktree")}>
              <Input label="Worktree setup command" value={c.worktree?.setup ?? ""} onChange={(e) => edit("worktree", { ...c, worktree: { ...c.worktree, setup: e.target.value } }, false)} onBlur={blur("worktree")} />
            </SettingRow>
            <SettingRow name="Worktree teardown" help="Runs when a task is merged or discarded.">
              <Input label="Worktree teardown command" value={c.worktree?.teardown ?? ""} onChange={(e) => edit("worktree", { ...c, worktree: { ...c.worktree, teardown: e.target.value } }, false)} onBlur={blur("worktree")} />
            </SettingRow>
            <SettingRow name="Extra variables" help="KEY=value per line; {port} and {task} are filled in, for example E2E_PORT={port}.">
              <Textarea label="Extra variables for agents" rows={2} value={envLines} onChange={(e) => edit("worktree", { ...c, worktree: { ...c.worktree, env: Object.fromEntries(toLines(e.target.value).map((l) => [l.split("=")[0]!.trim(), l.slice(l.indexOf("=") + 1).trim()]).filter(([k]) => k)) } }, false)} onBlur={blur("worktree")} />
            </SettingRow>
          </Card>
          <ErrorNote error={config.error} />
          <Presets repoId={repo.id} onApplied={(job) => { setJobId(job); setDraft(null); void config.reload() }} />
        </>
      )}
      <Card title="Maintenance">
        <p className="text-muted">Update brings this repository's forge setup to the current version (format, agent skill, missing features). Your checks, rules, method, features and debt are kept.</p>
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
        <p className="text-label text-muted">Removing only unregisters the repository here. Nothing in the repository is deleted.</p>
        {jobId && <JobLog id={jobId} height="h-48" onDone={() => { setDraft(null); void config.reload(); reload() }} />}
      </Card>
    </div>
  )
}
