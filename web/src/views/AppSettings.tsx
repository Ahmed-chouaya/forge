import { useState } from "react"
import { Badge, Button, Card, Input, Select, Switch } from "../pyre"
import { api, put, type AppSettings as Settings, type Health } from "../api"
import { usePoll } from "../hooks/usePoll"
import { ErrorNote, PageTitle } from "../ui/bits"
import { ModelPicker } from "../ui/ModelPicker"

function RemoteAccess() {
  const remote = usePoll(() => api<{ enabled: boolean; local: boolean }>("/api/remote"), 0, "remote")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const r = remote.data
  const change = async (body: Record<string, string>) => {
    setError(null)
    setSaved(null)
    try {
      await put("/api/remote", body)
      setPassword("")
      setSaved(body.password ? "Password set" : "Remote access turned off")
      await remote.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Card title="Remote access" action={<Badge tone={r?.enabled ? "fire" : "neutral"}>{r?.enabled ? "on" : "off"}</Badge>}>
      <p className="text-xs text-muted">Reach the app from your phone or another computer. With a password set, any device that is not this machine must sign in; this machine never needs it. The app also has to listen on your network: run <code className="text-spark">forge app --install --host 0.0.0.0</code> and open http://(this machine's address):4545. Use it on networks you trust, or over a VPN such as Tailscale.</p>
      {r && !r.local ? (
        <p className="text-sm text-muted">Change remote access from the forge machine itself.</p>
      ) : (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void change({ password }) }}>
          <Input label={r?.enabled ? "New password" : "Password"} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 12 characters. Stored only as a salted hash." />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="secondary" size="sm" disabled={password.length < 12}>{r?.enabled ? "Change password" : "Turn on remote access"}</Button>
            {r?.enabled && <Button variant="ghost" size="sm" onClick={() => void change({})}>Turn off</Button>}
            {saved && <span role="status" className="text-sm text-success">{saved}</span>}
          </div>
          <ErrorNote error={error} />
        </form>
      )}
    </Card>
  )
}

export function AppSettings() {
  const settings = usePoll(() => api<Settings>("/api/settings"), 0, "settings")
  const health = usePoll(() => api<Health>("/api/health"), 0, "health")
  const [draft, setDraft] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const s = draft ?? settings.data
  const save = async () => {
    if (!draft) return
    setError(null)
    try {
      await put("/api/settings", draft)
      setDraft(null)
      setSaved(true)
      await settings.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const tool = (ok: boolean | undefined, name: string) => <Badge tone={ok ? "success" : "danger"}>{name} {ok ? "found" : "missing"}</Badge>

  return (
    <div className="grid max-w-3xl gap-6">
      <PageTitle eyebrow="Applies to every repository" title="App settings" />
      {s && (
        <form className="grid gap-6" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <Card title="Agents">
            <Select
              label="Permissions"
              value={s.permissionMode}
              onChange={(e) => { setDraft({ ...s, permissionMode: e.target.value as Settings["permissionMode"] }); setSaved(false) }}
              options={[
                { value: "acceptEdits", label: "Edit files, run forge / npm / npx / node / git" },
                { value: "bypassPermissions", label: "Run anything without asking" },
                { value: "default", label: "Ask for everything (headless runs will stall)" },
              ]}
              hint="Agents run Claude Code headless in the repository folder. Use a separate branch or worktree for anything you care about."
            />
            <Select
              label="Where agents work"
              value={s.isolation}
              onChange={(e) => { setDraft({ ...s, isolation: e.target.value as Settings["isolation"] }); setSaved(false) }}
              options={[
                { value: "worktree", label: "Own worktree and branch per task (several at once)" },
                { value: "inplace", label: "In the repository folder (one at a time)" },
              ]}
              hint="With worktrees, each task gets a branch, a copy of the env files, linked node_modules and its own dev server port. Approve merges the branch; Discard deletes it."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Budget per task (USD)" type="number" min={0.5} step={0.5} value={String(s.maxTaskUsd)} onChange={(e) => { setDraft({ ...s, maxTaskUsd: Number(e.target.value) }); setSaved(false) }} hint="Claude Code stops the agent when it reaches this. OpenCode reports cost but cannot be capped." />
              <Input label="Daily budget per repository (USD)" type="number" min={1} step={1} value={String(s.dailyRepoUsd)} onChange={(e) => { setDraft({ ...s, dailyRepoUsd: Number(e.target.value) }); setSaved(false) }} hint="No new agents start once a repository has spent this today (UTC)." />
            </div>
            <ModelPicker label="Default model" allowDefault={false} value={s.model.includes(":") ? s.model : `claude:${s.model}`} onChange={(model) => { setDraft({ ...s, model }); setSaved(false) }} hint="Used when a task or team role does not pick one. Claude Code or OpenCode, any model this machine offers." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Stop after no progress (minutes)" type="number" min={1} max={240} step={0.5} value={String(s.stallMinutes)} onChange={(e) => { setDraft({ ...s, stallMinutes: Number(e.target.value) }); setSaved(false) }} hint="No output between steps for this long: the agent is stuck (a hang, a prompt waiting for input)." />
              <Input label="…while a step runs (minutes)" type="number" min={1} max={480} step={1} value={String(s.toolStallMinutes)} onChange={(e) => { setDraft({ ...s, toolStallMinutes: Number(e.target.value) }); setSaved(false) }} hint="The longer window while a command or model call is in flight, so test runs and slow models survive." />
              <Input label="Most tool calls per task" type="number" min={10} step={10} value={String(s.maxTaskSteps)} onChange={(e) => { setDraft({ ...s, maxTaskSteps: Number(e.target.value) }); setSaved(false) }} hint="Catches agents that loop. Works the same for every model and runtime." />
              <Input label="Hard time limit (minutes, 0 = none)" type="number" min={0} max={1440} step={5} value={String(s.maxTaskMinutes)} onChange={(e) => { setDraft({ ...s, maxTaskMinutes: Number(e.target.value) }); setSaved(false) }} hint="Off by default: an agent that keeps making progress may keep working." />
            </div>
            <p className="text-xs text-muted">When forge stops a team's agent, the team sends it back to the same session to commit what works and finish; that counts as one attempt.</p>
            <Switch checked={s.commit} onCheckedChange={(commit) => { setDraft({ ...s, commit }); setSaved(false) }} label="In-place agents commit verified work on the current branch (never push)" />
            <Switch checked={s.notify} onCheckedChange={(notify) => { setDraft({ ...s, notify }); setSaved(false) }} label="Desktop notification when an agent finishes" />
          </Card>
          <ErrorNote error={error ?? settings.error} />
          <div className="flex items-center gap-3">
            <Button type="submit" lit={Boolean(draft)} disabled={!draft}>Save settings</Button>
            {saved && <span role="status" className="text-sm text-success">Saved</span>}
          </div>
        </form>
      )}
      <RemoteAccess />
      <Card title="This machine">
        <div className="flex flex-wrap gap-2">
          {tool(health.data?.claude, "claude")}
          {tool(health.data?.node, "node")}
          {tool(health.data?.git, "git")}
        </div>
        <p className="text-xs text-muted">Forge CLI: <span className="text-ink">{health.data?.forgeCli ?? "…"}</span></p>
      </Card>
    </div>
  )
}
