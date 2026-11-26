import { useState } from "react"
import { Badge, Button, Checkbox, Dialog, Input, Switch, Textarea, cn } from "../pyre"
import { api, post, put, type Feature } from "../api"
import { usePoll } from "../hooks/usePoll"
import { ErrorNote, Empty, JobLog, td, th } from "../ui/bits"
import type { RepoProps } from "./RepoView"

const STEP_HELP = 'One step per line, as JSON: {"click": "text=Save"} · {"fill": {"selector": "#email", "value": "a@b.c"}} · {"press": {"selector": "#q", "key": "Enter"}} · {"expectUrl": "q=nord"} · {"expectText": "Saved"} · {"expectVisible": "role=dialog"} · {"goto": "/x"} · {"wait": 500}'

function parseSteps(text: string): { steps: Feature["steps"]; error: string | null } {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean)
  try {
    return { steps: lines.map((l) => JSON.parse(l) as Record<string, unknown>), error: null }
  } catch {
    return { steps: [], error: "Each line must be one JSON step." }
  }
}

function Editor({ feature, onClose, onSave }: { feature: Feature | null; onClose: () => void; onSave: (f: Feature) => Promise<void> }) {
  const [draft, setDraft] = useState<Feature | null>(feature)
  const [stepsText, setStepsText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (feature && draft?.id !== feature.id) {
    setDraft(feature)
    setStepsText((feature.steps ?? []).map((s) => JSON.stringify(s)).join("\n"))
    setError(null)
  }
  const parsed = parseSteps(stepsText)
  const save = async () => {
    if (!draft || parsed.error) return
    setBusy(true)
    setError(null)
    try {
      const next: Feature = { ...draft, steps: parsed.steps }
      if (!next.skip) delete next.skip
      await onSave(next)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={Boolean(feature)} onClose={onClose} title={`Feature · ${feature?.id ?? ""}`}>
      {draft && (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <Input label="Path" value={draft.path ?? ""} placeholder="/brands/nordvpn" onChange={(e) => setDraft({ ...draft, path: e.target.value || null })} hint={draft.source ? `Page source: ${draft.source}` : undefined} />
          <Switch checked={Boolean(draft.auth)} onCheckedChange={(auth) => setDraft({ ...draft, auth })} label="Needs a signed-in user" />
          <Textarea label="Steps" rows={7} value={stepsText} onChange={(e) => setStepsText(e.target.value)} error={parsed.error ?? undefined} hint={STEP_HELP} className="[&_textarea]:text-xs" />
          <Input label="Skip reason" value={draft.skip ?? ""} placeholder="Leave empty to verify this feature" onChange={(e) => setDraft({ ...draft, skip: e.target.value })} />
          <ErrorNote error={error} />
          <Button type="submit" lit={!busy} disabled={busy || Boolean(parsed.error) || (!draft.skip && !draft.path)}>{busy ? "Saving…" : "Save feature"}</Button>
        </form>
      )}
    </Dialog>
  )
}

export function Features({ repo, jobs, reload }: RepoProps) {
  const data = usePoll(() => api<{ features: Feature[] }>(`/api/repos/${repo.id}/features`), 0, `features-${repo.id}`)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<Feature | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const features = data.data?.features ?? []
  const q = query.toLowerCase()
  const shown = features.filter((f) => !q || f.id.toLowerCase().includes(q) || (f.path ?? "").toLowerCase().includes(q))
  const runnable = features.filter((f) => !f.skip && f.path)
  const verifying = jobs.some((j) => j.status === "running" && j.kind === "verify")
  const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const save = async (f: Feature) => {
    await put(`/api/repos/${repo.id}/features`, { features: features.map((x) => (x.id === f.id ? f : x)) })
    await data.reload()
  }
  const run = async (kind: string, ids: string[] = []) => {
    setError(null)
    try {
      const res = await post<{ job: string }>(`/api/repos/${repo.id}/jobs`, { kind, features: ids })
      setJobId(res.job)
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Input label="Filter" placeholder="id or path" value={query} onChange={(e) => setQuery(e.target.value)} className="w-64" />
        <span className="pb-2.5 text-xs text-muted">{runnable.length} of {features.length} verifiable · {features.filter((f) => (f.steps ?? []).length).length} with steps</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => void run("discover")}>Find new pages</Button>
          <Button lit={selected.size > 0 && !verifying} disabled={selected.size === 0 || verifying} onClick={() => void run("verify", [...selected])}>Verify selected{selected.size ? ` (${selected.size})` : ""}</Button>
        </div>
      </div>
      <ErrorNote error={error ?? data.error} />
      {jobId && <JobLog id={jobId} height="h-48" onDone={() => { void data.reload(); reload() }} />}
      {data.data && shown.length === 0 && <Empty>No features match.</Empty>}
      {shown.length > 0 && (
        <div className="relative min-w-0 overflow-x-auto border border-line bg-surface">
          <table className="w-full min-w-[720px] border-collapse">
            <thead>
              <tr>
                <th className={cn(th, "w-10")}><span className="sr-only">Select</span></th>
                <th className={th}>Feature</th><th className={th}>Path</th><th className={th}>Signed in</th><th className={th}>Steps</th><th className={th}>State</th><th className={th}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((f) => {
                const can = !f.skip && Boolean(f.path)
                return (
                  <tr key={f.id} className="transition-colors hover:bg-surface-2 [&>td]:align-middle">
                    <td className={td}>
                      <Checkbox aria-label={`Select ${f.id}`} disabled={!can} checked={selected.has(f.id)} onChange={() => toggle(f.id)} />
                    </td>
                    <td className={td}>
                      <button type="button" onClick={() => setEditing(f)} className="text-left font-bold underline-offset-4 hover:text-flame hover:underline focus-visible:outline-2 focus-visible:outline-flame">{f.id}</button>
                    </td>
                    <td className={cn(td, "text-muted")}>{f.path ?? "—"}</td>
                    <td className={td}>{f.auth ? "yes" : "no"}</td>
                    <td className={cn(td, "tabular-nums")}>{(f.steps ?? []).length || "—"}</td>
                    <td className={td}>{f.skip ? <Badge title={f.skip}>skipped</Badge> : <Badge tone="success">active</Badge>}</td>
                    <td className={cn(td, "text-right whitespace-nowrap")}>
                      <Button size="sm" variant="ghost" disabled={!can || verifying} onClick={() => void run("verify", [f.id])}>Verify</Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Editor feature={editing} onClose={() => setEditing(null)} onSave={save} />
    </div>
  )
}
