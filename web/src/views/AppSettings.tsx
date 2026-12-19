import { usePairing, type RemoteStatus } from "../hooks/usePairing"
import { desktop, mobileApp, changeHost, remote as onPhone } from "../session"
import { QRCodeSVG } from "qrcode.react"
import { useState, type ReactNode } from "react"
import { Badge, Banner, Button, Card, Dialog, ErrorNote, Input, Level, PageHeader, Select, SettingRow, Switch, Textarea, stepIndex, useSaveQueue } from "../pyre"
import { api, post, put, del, type AppSettings as Settings, type Health, type Tracker, type Leftover } from "../api"
import { usePoll } from "../hooks/usePoll"
import { ModelPicker } from "../ui/ModelPicker"

type NumberKey = "maxTaskUsd" | "dailyRepoUsd" | "stallMinutes" | "toolStallMinutes" | "maxTaskSteps" | "weeklyShare"

const LIMITS: { key: NumberKey; name: string; help: string; steps: number[]; show: (n: number) => string }[] = [
  { key: "maxTaskUsd", name: "Per task", help: "Claude Code stops here unless a subscription uses the weekly share. OpenCode stops when a step reports reaching this amount, so spending can go over.", steps: [2, 5, 10, 20, 30, 40], show: (n) => `$${n}` },
  { key: "dailyRepoUsd", name: "Per repository per day", help: "For pay-per-use billing: no new agents once a repository spent this today (UTC). A Claude subscription uses the weekly share instead.", steps: [10, 20, 40, 80, 120, 200], show: (n) => `$${n}` },
  { key: "stallMinutes", name: "Stop a silent agent", help: "No output between steps for this long: the agent is stuck.", steps: [2, 5, 7.5, 10, 20, 30], show: (n) => `${n} min` },
  { key: "toolStallMinutes", name: "Silent inside a step", help: "The longer window while a command or model call runs, so tests and slow models survive.", steps: [5, 10, 15, 20, 30, 60], show: (n) => `${n} min` },
  { key: "maxTaskSteps", name: "Most tool calls per task", help: "Catches agents that loop. Works the same for every model.", steps: [50, 100, 150, 250, 500, 1000], show: (n) => String(n) },
]

function ErrorTracker() {
  const initial = usePoll(() => api<Tracker>("/api/tracker"), 0, "tracker")
  const [saved, setSaved] = useState<Tracker | null>(null)
  const stored = saved ?? initial.data
  const [address, setAddress] = useState<string | null>(null)
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const url = address ?? stored?.url ?? ""
  const save = async (remove: boolean) => {
    setBusy(true)
    setError(null)
    try {
      setSaved(await put<Tracker>("/api/tracker", remove ? { url: stored?.url, token: "" } : { url, token: token || undefined }))
      setToken("")
      setAddress(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card title="Error tracker" action={<Badge tone={stored?.tokenSet ? "success" : "neutral"}>{stored?.tokenSet ? "Token saved" : "No token"}</Badge>}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void save(false) }}>
        <Input label="Sentry address" placeholder="https://sentry.io" value={url} disabled={busy} onChange={(e) => setAddress(e.target.value)} hint="Forge reads unresolved errors for projects you choose in Automations." />
        <Input label="Auth token" type="password" autoComplete="new-password" disabled={busy} value={token} onChange={(e) => setToken(e.target.value)} placeholder={stored?.tokenSet ? "saved; type to replace" : "Read-only token"} />
        <ErrorNote error={error ?? initial.error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary" size="sm" disabled={busy || !url || !stored}>Save tracker</Button>
          {stored?.tokenSet && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void save(true)}>Remove token</Button>}
        </div>
      </form>
    </Card>
  )
}

type PushStatus = { publicKey: string; enabled: boolean }

function Alerts() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const supported = "PushManager" in window && "Notification" in window && "serviceWorker" in navigator
  const status = usePoll(() => supported ? api<PushStatus>("/api/push") : Promise.resolve(null), 0, "alerts")
  const change = async () => {
    const state = status.data
    if (!state) return
    setBusy(true)
    setError(null)
    try {
      if (!state.enabled && await Notification.requestPermission() !== "granted") throw new Error("Allow notifications for this site in your browser settings to receive alerts.")
      const worker = await navigator.serviceWorker.ready
      const current = await worker.pushManager.getSubscription()
      if (state.enabled) {
        await put("/api/push", { subscription: null })
        await current?.unsubscribe()
      } else {
        const raw = atob(state.publicKey.replaceAll("-", "+").replaceAll("_", "/") + "=")
        const key = Uint8Array.from(raw, (c) => c.charCodeAt(0))
        if (current) await current.unsubscribe()
        const subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
        await put("/api/push", { subscription: subscription.toJSON() })
      }
      await status.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card title="Alerts on this device">
      <p className="max-w-[68ch] text-muted">Get a short notice for decisions, failed runs and your briefing. Project details stay inside Forge.</p>
      {supported ? <Button variant="secondary" size="sm" disabled={busy || !status.data} onClick={() => void change()}>{status.data?.enabled ? "Turn off alerts" : "Enable alerts"}</Button> : <p className="text-muted">This browser cannot receive alerts. On iPhone, add Forge to the Home Screen and open it there.</p>}
      <ErrorNote error={error ?? status.error} />
    </Card>
  )
}

function RemoteAccess() {
  const remote = usePoll(() => api<RemoteStatus>("/api/remote"), 0, "remote")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [result, setResult] = useState<RemoteStatus | null>(null)
  const r = result ?? remote.data
  const [verified, setVerified] = useState(false)
  const { pairing, link, start, close } = usePairing(setResult, setSaved, setError)
  const change = async (operation: () => Promise<RemoteStatus>, message: string, setup = false) => {
    setVerified(false)
    setError(null)
    setSaved(null)
    setBusy(true)
    try {
      const state = await operation()
      setResult({ ...state, available: remote.data?.available })
      setVerified(setup && Boolean(state.url))
      setPassword("")
      setSaved(message)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  if (mobileApp) return <Card title="Connected computer"><p className="break-all text-muted">{location.host}</p><Button variant="secondary" onClick={changeHost}>Change computer</Button></Card>
  if (onPhone) return desktop ? <p className="text-muted">Manage signed-in devices on the Forge machine.</p> : <Alerts />
  return (
    <Card title="Remote access" action={<Badge tone={verified ? "spark" : "neutral"}>{verified ? "Private link ready" : r?.url && r.available ? "Check private link" : "Local only"}</Badge>}>
      <p className="max-w-[68ch] text-muted">Reach Forge from a phone or computer on your private Tailscale network. A signed-in device can control projects and releases. Only this machine can change remote access.</p>
      {r?.local && <>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void change(() => put("/api/remote", { password }), "Password set. Other devices have been signed out.") }}>
          <Input label={r.enabled ? "New password" : "Password"} type="password" autoComplete="new-password" value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} hint="At least 12 characters. Changing it signs out every remote device." />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" size="sm" disabled={busy || password.length < 12}>{r.enabled ? "Change password" : "Set password"}</Button>
            {r.enabled && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void change(() => put("/api/remote", { disable: true }), "Remote access is off. Remove any remaining Tailscale mapping before retiring Forge.")}>Turn off remote access</Button>}
          </div>
        </form>
        {r.enabled && (r.available ? <>
          <p className="max-w-[68ch] text-muted">Setup uses Tailscale Serve on port 8443. Your machine’s network name appears in public certificate logs. Never enable Funnel here. It could expose Forge publicly.</p>
          <div className="flex flex-wrap gap-2">
            {r.url && <Button lit size="sm" disabled={busy || pairing} onClick={start}>Pair device</Button>}
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void change(() => post("/api/remote/setup", {}), "Private link verified.", true)}>{r.url ? "Verify Tailscale" : "Set up Tailscale"}</Button>
          </div>
          <Dialog open={pairing} onClose={close} title="Pair device">
            <div className="grid gap-4">
              <p>With Tailscale on, choose Scan QR code in Forge on your phone. Use your camera app to pair a browser instead.</p>
              {link ? <>
                <QRCodeSVG role="img" aria-label="Pairing QR code" value={link} marginSize={4} size={256} className="mx-auto h-auto max-w-full" />
                <p className="break-all text-center text-flame">{new URL(link).host}</p>
              </> : <p role="status">Checking Tailscale…</p>}
              <p className="text-muted">Keep this code private. The first scan grants full access to Forge. It expires in two minutes or when you close this window.</p>
            </div>
          </Dialog>
          {verified && r.url && <p className="break-all text-flame">{r.url}</p>}
        </> : <p className="text-muted">Setup requires Forge on port 4545 and port 4547 free.</p>)}
        {r.enabled && <div className="grid gap-3">
          <div className="flex items-center justify-between gap-2"><h3 className="text-title">Signed-in devices</h3>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void change(() => api("/api/remote"), "Device list refreshed.")}>Refresh devices</Button>
          </div>
          <p className="text-muted">Paired devices expire after 30 days of inactivity. Password sign-ins last 30 days. Labels come from Tailscale and may be inaccurate. Installed apps may appear separately.</p>
          {r.devices?.length ? r.devices.map((d) => (
            <SettingRow key={d.id} name={d.label + " · " + d.id.slice(0, 6)} help={"Last seen " + new Date(d.lastSeen * 1000).toLocaleString() + (d.alerts ? " · alerts on" : "")}>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void change(() => del("/api/devices/" + d.id), "Device removed.")}>Remove device</Button>
            </SettingRow>
          )) : <p className="text-muted">No remote devices signed in.</p>}
        </div>}
        {saved && <span role="status" className="text-success">{saved}</span>}
      </>}
      <ErrorNote error={error ?? remote.error} />
    </Card>
  )
}

function Leftovers() {
  const list = usePoll(() => api<Leftover[]>("/api/leftovers"), 10_000, "leftovers")
  const [error, setError] = useState<string | null>(null)
  const left = list.data ?? []
  if (!left.length) return null
  const mb = Math.round(left.reduce((sum, l) => sum + l.rss, 0) / 1024 / 1024)
  const stop = async () => {
    setError(null)
    try {
      await post("/api/leftovers/stop", left.map(({ pid, start }) => ({ pid, start })))
      await new Promise((r) => setTimeout(r, 1000))
      await list.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Card flush title="Leftover processes">
      <SettingRow name={`${left.length} leftover process${left.length === 1 ? "" : "es"} from earlier runs (${mb} MB)`} help={left.map((l) => `${l.cmd.slice(0, 120)} · ${l.cwd}`).join("; ")} aside={<ErrorNote error={error} />}>
        <Button variant="secondary" size="sm" onClick={() => void stop()}>Stop them</Button>
      </SettingRow>
    </Card>
  )
}

export function AppSettings() {
  const settings = usePoll(() => api<Settings>("/api/settings"), 0, "settings")
  const health = usePoll(() => api<Health>("/api/health"), 0, "health")
  const { run, note } = useSaveQueue()
  const [local, setLocal] = useState<Partial<Settings>>({})
  const [minutes, setMinutes] = useState<string | null>(null)
  const [ports, setPorts] = useState<string | null>(null)
  const [folders, setFolders] = useState<string | null>(null)
  const [chief, setChief] = useState<{ projectsFolder?: string; neverShip?: string; chiefProjectsPerDay?: string; chiefTeamsPerDay?: string }>({})
  const leave = (key: keyof typeof chief, value: Settings[keyof Settings] | undefined) => {
    if (chief[key] !== undefined && value !== undefined) save(key, value as never)
    setChief((c) => ({ ...c, [key]: undefined }))
  }
  const [reserve, setReserve] = useState<string | null>(null)
  const [askUnfenced, setAskUnfenced] = useState(false)
  const s = settings.data ? { ...settings.data, ...local } : null
  const drop = (key: keyof Settings) => setLocal((l) => { const r = { ...l }; delete r[key]; return r })
  const save = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setLocal((l) => ({ ...l, [key]: value }))
    void run(key, async () => {
      const fresh = await api<Settings>("/api/settings")
      await put("/api/settings", { ...fresh, [key]: value })
      await settings.reload()
      drop(key)
    }, () => { drop(key); setMinutes(null); void settings.reload() })
  }
  const tool = (ok: boolean | undefined, name: string) => <Badge tone={ok ? "success" : "danger"}>{name} {ok ? "found" : "missing"}</Badge>
  const exact = (text: string): ReactNode => <span className="text-ink">{text}</span>
  const week = health.data?.claudeWeek
  const share: (typeof LIMITS)[number] = {
    key: "weeklyShare",
    name: "Weekly Claude share",
    help: `When your Claude subscription's week is this full, forge starts no new agents until the week resets. Running agents finish their task and verifiers still check finished work; chats with the chief of staff and the lead still work. Your own Claude Code use counts too. ${week ? `This week: ${Math.round(week.used * 100)}% used, resets ${week.resetsText}.` : "Not reported yet: the next Claude Code agent run reports it. Until then the dollar limits apply."}${s && s.weeklyShare >= 100 ? " No limit: the dollar caps are off too, so only the limits below stop an agent." : ""}`,
    steps: [10, 25, 40, 50, 60, 75, 90, 100],
    show: (n) => (n >= 100 ? "no limit" : `${n}%`),
  }

  return (
    <div className="grid max-w-5xl gap-6">
      <PageHeader title="App settings" sub="For every repository. Each setting saves when you change it." />
      <ErrorNote error={settings.error} />
      {s && (
        <>
          <Card flush title="Models">
            <SettingRow name="Default model" help="Applies when a chat, task or role has no model. Free OpenCode models run anonymously. Other OpenCode models require a stored API key that commands in the job can read." aside={note("model")}>
              <ModelPicker allowDefault={false} value={s.model.includes(":") ? s.model : `claude:${s.model}`} onChange={(model) => save("model", model)} />
            </SettingRow>
            <SettingRow name="Permissions" help="What headless agents may run without asking." aside={note("permissionMode")}>
              <Select aria-label="Permissions" value={s.permissionMode} onChange={(e) => save("permissionMode", e.target.value as Settings["permissionMode"])} options={[
                { value: "acceptEdits", label: "Edit files, run forge, npm, npx, node and git" },
                { value: "bypassPermissions", label: "Run anything without asking" },
                { value: "default", label: "Ask for everything (headless runs will stall)" },
              ]} />
            </SettingRow>
            <SettingRow name="Where agents work" help="Own worktree per task lets several run at once; each gets a branch, env files and its own dev server port." aside={note("isolation")}>
              <Select aria-label="Where agents work" value={s.isolation} onChange={(e) => save("isolation", e.target.value as Settings["isolation"])} options={[
                { value: "worktree", label: "Own worktree and branch per task" },
                { value: "inplace", label: "In the repository folder (one at a time)" },
              ]} />
            </SettingRow>
          </Card>
          <Card flush title="Agents">
            <SettingRow name="Commit finished work" help="In-place agents commit verified work on the current branch. Agents never push." aside={note("commit")}>
              <Switch label="Commit finished work" labelHidden checked={s.commit} onCheckedChange={(v) => save("commit", v)} />
            </SettingRow>
            <SettingRow name="Notify me" help="A desktop notification when an agent finishes." aside={note("notify")}>
              <Switch label="Notify me" labelHidden checked={s.notify} onCheckedChange={(v) => save("notify", v)} />
            </SettingRow>
          </Card>
          <Card flush title="Budgets and limits">
            {[share, ...LIMITS].map((l) => {
              const value = s[l.key]
              const idx = stepIndex(value, l.steps)
              return (
                <SettingRow key={l.key} name={l.name} help={l.help} aside={note(l.key) ?? exact(l.show(value))}>
                  <Level label={l.name} steps={l.steps.length} value={idx} onChange={(i) => save(l.key, l.steps[i]!)} ends={[l.show(l.steps[0]!), l.show(l.steps.at(-1)!)]} valueText={`${l.show(value)}${Number.isInteger(idx) ? "" : ", between steps"}`} />
                </SettingRow>
              )
            })}
            <SettingRow name="Kept for fixes (points)" help="While a trigger is on, ordinary work stops this many points before your weekly share. Trigger fixes still stop at your share. Use 0 to turn off the reserve." aside={note("fixReserve")}>
              <Input label="Kept for fixes (points)" type="number" min={0} max={50} step={1} className="max-w-40" value={reserve ?? String(s.fixReserve)} onChange={(e) => setReserve(e.target.value)} onBlur={() => { if (reserve?.trim()) save("fixReserve", Number(reserve)); setReserve(null) }} />
            </SettingRow>
            <SettingRow name="Time limit per task" help="0 means no limit: an agent that keeps making progress may keep working. Saves when you leave the field." aside={note("maxTaskMinutes")}>
              <Input label="Minutes" type="number" min={0} max={1440} step={5} className="max-w-40" value={minutes ?? String(s.maxTaskMinutes)} onChange={(e) => setMinutes(e.target.value)} onBlur={() => { if (minutes !== null && minutes.trim() !== "" && Number.isFinite(Number(minutes))) save("maxTaskMinutes", Number(minutes)); setMinutes(null) }} />
            </SettingRow>
          </Card>
          <p className="text-label text-muted">When forge stops a team's agent, the team sends it back to the same session to commit what works and finish; that counts as one attempt.</p>
          <Card flush title="Chief of staff">
            {!(s.neverShip ?? []).length && <div className="px-4 pt-4"><Banner tone="warning">Your never-ship list is empty, so the chief creates no project, team or routine until you add the repositories it must never touch.</Banner></div>}
            <SettingRow name="Projects folder" help="The only folder the chief creates projects in or registers repositories from. Saves when you leave the field." aside={note("projectsFolder")}>
              <Input label="Projects folder" className="max-w-80" value={chief.projectsFolder ?? s.projectsFolder ?? "~/Projects"} onChange={(e) => setChief({ ...chief, projectsFolder: e.target.value })} onBlur={() => leave("projectsFolder", chief.projectsFolder?.trim())} />
            </SettingRow>
            <SettingRow name="Never ship" help="Repositories the chief may never register: one folder or repository URL per line. Folders inside them and copies with the same origin count too. Saves when you leave the field." aside={note("neverShip")}>
              <Textarea label="Never ship" rows={3} value={chief.neverShip ?? (s.neverShip ?? []).join("\n")} onChange={(e) => setChief({ ...chief, neverShip: e.target.value })} onBlur={() => leave("neverShip", chief.neverShip?.split("\n").map((l) => l.trim()).filter(Boolean))} />
            </SettingRow>
            <SettingRow name="New projects per 24 hours" help="Projects the chief may create or register in any 24 hours. 0: none." aside={note("chiefProjectsPerDay")}>
              <Input label="Projects" type="number" min={0} max={20} className="max-w-40" value={chief.chiefProjectsPerDay ?? String(s.chiefProjectsPerDay ?? 2)} onChange={(e) => setChief({ ...chief, chiefProjectsPerDay: e.target.value })} onBlur={() => leave("chiefProjectsPerDay", chief.chiefProjectsPerDay?.trim() ? Number(chief.chiefProjectsPerDay) : undefined)} />
            </SettingRow>
            <SettingRow name="New teams per 24 hours" help="Teams the chief may start in any 24 hours, with its new projects. 0: none." aside={note("chiefTeamsPerDay")}>
              <Input label="Teams" type="number" min={0} max={20} className="max-w-40" value={chief.chiefTeamsPerDay ?? String(s.chiefTeamsPerDay ?? 4)} onChange={(e) => setChief({ ...chief, chiefTeamsPerDay: e.target.value })} onBlur={() => leave("chiefTeamsPerDay", chief.chiefTeamsPerDay?.trim() ? Number(chief.chiefTeamsPerDay) : undefined)} />
            </SettingRow>
          </Card>
          <Card flush title="Agent fence" action={<Badge tone={health.data?.fence?.ok ? "success" : "danger"}>{health.data?.fence?.ok ? "on" : "not available"}</Badge>}>
            <p className="max-w-[68ch] px-4 pt-4 text-muted">{health.data?.fence?.message ?? "…"} Commands your repositories define (checks, verifier commands, dev servers, worktree hooks) run fenced too.</p>
            <SettingRow name="Ports agents may reach on this machine" help="Local services agents need, such as a database (5432) or Redis (6379). Comma-separated. Forge's own ports are never reachable. Saves when you leave the field." aside={note("sandboxPorts")}>
              <Input label="Ports" className="max-w-60" value={ports ?? (s.sandboxPorts ?? []).join(", ")} onChange={(e) => setPorts(e.target.value)} onBlur={() => { if (ports !== null) save("sandboxPorts", ports.split(/[\s,]+/).filter(Boolean).map(Number)); setPorts(null) }} />
            </SettingRow>
            <SettingRow name="Extra folders agents may read" help="Folders in your home a toolchain needs that the fence does not know. One per line. Read-only. Saves when you leave the field." aside={note("sandboxHome")}>
              <Textarea label="Folders" rows={3} value={folders ?? (s.sandboxHome ?? []).join("\n")} onChange={(e) => setFolders(e.target.value)} onBlur={() => { if (folders !== null) save("sandboxHome", folders.split("\n").map((f) => f.trim()).filter(Boolean)); setFolders(null) }} />
            </SettingRow>
            <SettingRow name="Allow unfenced agents" help="Only if the fence cannot run on this machine. Agents then run as you, as before." aside={note("allowUnfenced")}>
              <Switch label="Allow unfenced agents" labelHidden checked={!!s.allowUnfenced} onCheckedChange={(v) => (v ? setAskUnfenced(true) : save("allowUnfenced", false))} />
            </SettingRow>
          </Card>
          <Dialog open={askUnfenced} onClose={() => setAskUnfenced(false)} title="Run agents unfenced?">
            <div className="grid gap-4">
              <p className="text-title">Agents can then read your keys, change forge's settings through its API, and push.</p>
              <p className="text-muted">This applies only when the fence is not available on this machine.</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" onClick={() => setAskUnfenced(false)}>Keep the fence</Button>
                <Button variant="secondary" className="border-danger/60 text-danger" onClick={() => { save("allowUnfenced", true); setAskUnfenced(false) }}>Allow unfenced agents</Button>
              </div>
            </div>
          </Dialog>
        </>
      )}
      <Leftovers />
      <ErrorTracker />
      <RemoteAccess />
      <Card title="This machine">
        <div className="flex flex-wrap gap-2">
          {tool(health.data?.claude, "claude")}
          {tool(health.data?.opencode, "opencode")}
          {tool(health.data?.node, "node")}
          {tool(health.data?.git, "git")}
        </div>
        <p className="text-label text-muted">Forge CLI: <span className="text-ink [overflow-wrap:anywhere]">{health.data?.forgeCli ?? "…"}</span></p>
      </Card>
    </div>
  )
}
