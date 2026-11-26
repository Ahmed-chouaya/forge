import { useState } from "react"
import { Badge, Button, Card, Input, Select, Switch } from "../pyre"
import { api, put, type AppSettings as Settings, type Health } from "../api"
import { usePoll } from "../hooks/usePoll"
import { ErrorNote, PageTitle } from "../ui/bits"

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
              <Input label="Budget per task (USD)" type="number" min={0.5} step={0.5} value={String(s.maxTaskUsd)} onChange={(e) => { setDraft({ ...s, maxTaskUsd: Number(e.target.value) }); setSaved(false) }} hint="Claude Code stops the agent when it reaches this." />
              <Input label="Daily budget per repository (USD)" type="number" min={1} step={1} value={String(s.dailyRepoUsd)} onChange={(e) => { setDraft({ ...s, dailyRepoUsd: Number(e.target.value) }); setSaved(false) }} hint="No new agents start once a repository has spent this today (UTC)." />
            </div>
            <Input label="Model" placeholder="Claude Code default" value={s.model} onChange={(e) => { setDraft({ ...s, model: e.target.value }); setSaved(false) }} hint="Optional, e.g. claude-opus-5-5. Empty uses your Claude Code default." />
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
