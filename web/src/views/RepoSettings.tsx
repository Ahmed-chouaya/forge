import { useState } from "react"
import { Button, Card, Input, Switch, Textarea } from "../pyre"
import { api, del, post, put, type ForgeConfig } from "../api"
import { usePoll } from "../hooks/usePoll"
import { ErrorNote, JobLog } from "../ui/bits"
import type { RepoProps } from "./RepoView"

const lines = (v: string[] | undefined) => (v ?? []).join("\n")
const toList = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean)
const toLines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean)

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
  const viewports = c?.viewports ?? ["desktop"]
  const setViewport = (v: "desktop" | "phone", on: boolean) => {
    if (!c) return
    const next = on ? [...new Set([...viewports, v])] : viewports.filter((x) => x !== v)
    edit({ ...c, viewports: next.length ? next : ["desktop"] })
  }

  return (
    <div className="grid max-w-4xl gap-6">
      {c && (
        <form className="grid gap-6" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <Card title="App under test">
            <div className="grid gap-4 md:grid-cols-2">
              <Input label="Dev server command" value={c.dev.command} onChange={(e) => edit({ ...c, dev: { ...c.dev, command: e.target.value } })} hint="Forge starts it when nothing answers at the URL." />
              <Input label="Dev server URL" value={c.dev.url} onChange={(e) => edit({ ...c, dev: { ...c.dev, url: e.target.value } })} hint="Give every checkout its own port." />
              <Input label="Typecheck command" value={c.typecheck ?? ""} onChange={(e) => edit({ ...c, typecheck: e.target.value })} />
              <Input label="Lint paths" value={c.lint.paths.join(", ")} onChange={(e) => edit({ ...c, lint: { paths: toList(e.target.value) } })} hint="Comma separated, e.g. src" />
            </div>
            <div className="flex flex-wrap gap-6">
              <Switch checked={viewports.includes("desktop")} onCheckedChange={(on) => setViewport("desktop", on)} label="Verify on desktop" />
              <Switch checked={viewports.includes("phone")} onCheckedChange={(on) => setViewport("phone", on)} label="Verify on phone (fails on sideways overflow)" />
            </div>
          </Card>
          <Card title="Agents">
            <Textarea label="Instructions for every agent task" rows={4} value={c.agent?.instructions ?? ""} onChange={(e) => edit({ ...c, agent: { ...c.agent, instructions: e.target.value } })} hint="Added to every task in this repository. They override conflicting rules in AGENTS.md or CLAUDE.md, e.g. skip a workflow that pauses for a human." />
          </Card>
          <Card title="Signed-in pages">
            <div className="grid gap-4 md:grid-cols-3">
              <Input label="Login path" value={c.auth?.loginPath ?? ""} onChange={(e) => edit({ ...c, auth: { loginPath: e.target.value, emailEnv: c.auth?.emailEnv ?? "TEST_USER_EMAIL", passwordEnv: c.auth?.passwordEnv ?? "TEST_USER_PASSWORD" } })} />
              <Input label="Email variable" value={c.auth?.emailEnv ?? ""} onChange={(e) => edit({ ...c, auth: { loginPath: c.auth?.loginPath ?? "/login", emailEnv: e.target.value, passwordEnv: c.auth?.passwordEnv ?? "TEST_USER_PASSWORD" } })} />
              <Input label="Password variable" value={c.auth?.passwordEnv ?? ""} onChange={(e) => edit({ ...c, auth: { loginPath: c.auth?.loginPath ?? "/login", emailEnv: c.auth?.emailEnv ?? "TEST_USER_EMAIL", passwordEnv: e.target.value } })} />
            </div>
            <p className="text-xs text-muted">Values are read from the environment, .env or .env.local. Forge never stores the password; it saves the browser session locally for 12 hours.</p>
          </Card>
          <Card title="Rule settings">
            <div className="grid gap-4 md:grid-cols-2">
              <Textarea label="Server-only paths" rows={3} value={lines(c.rules.serverOnly)} onChange={(e) => edit({ ...c, rules: { ...c.rules, serverOnly: toLines(e.target.value) } })} hint="Client components may not import these. One glob per line." />
              <Textarea label="useEffect allowed in" rows={3} value={lines(c.rules.effectsAllowed)} onChange={(e) => edit({ ...c, rules: { ...c.rules, effectsAllowed: toLines(e.target.value) } })} hint="Shared, tested hooks. One glob per line." />
              <Textarea label="Timers allowed in" rows={3} value={lines(c.rules.timersAllowed)} onChange={(e) => edit({ ...c, rules: { ...c.rules, timersAllowed: toLines(e.target.value) } })} />
              <Textarea label="Allowed comments" rows={3} value={lines(c.rules.commentsAllowed)} onChange={(e) => edit({ ...c, rules: { ...c.rules, commentsAllowed: toLines(e.target.value) } })} hint="Regular expressions, one per line." />
              <Textarea label="Ignore console errors" rows={3} value={lines(c.ignoreConsole)} onChange={(e) => edit({ ...c, ignoreConsole: toLines(e.target.value) })} hint="Regular expressions for third-party noise." className="md:col-span-2" />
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
      <Card title="Maintenance">
        <p className="text-sm text-muted">Update copies the latest pack rules and agent skill into the repo and adds any missing pages. Your settings, features, local rules and debt are kept.</p>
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
