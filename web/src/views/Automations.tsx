import { useState } from "react"
import { Badge, Button, Card, Dialog, Input, Select, Switch, Textarea, cn } from "../pyre"
import { api, del, post, put } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { ErrorNote, Empty, ago } from "../ui/bits"
import type { RepoProps } from "./RepoView"

export type Schedule = {
  id: string
  repo: string
  name: string
  action: "verify" | "check" | "discover" | "agent" | "github"
  prompt: string
  at: string | null
  days: number[]
  everyHours: number | null
  label: string | null
  enabled: boolean
  lastRun: number | null
  lastJob: string | null
  lastNote: string | null
  nextRun: number | null
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

const TEMPLATES: { key: string; title: string; text: string; draft: Partial<Schedule> }[] = [
  { key: "verify", title: "Verify every page", text: "Each morning, open every feature on desktop and phone. A failure lands in the inbox.", draft: { name: "Morning verify", action: "verify", at: "07:00" } },
  { key: "garden", title: "Garden lint debt", text: "Each night an agent fixes a few old lint violations, one rule at a time, with proof.", draft: { name: "Nightly gardening", action: "agent", at: "02:00", prompt: "Garden lint debt: pick the rule with the most remaining debt that you can fix mechanically and safely, fix up to 10 of its violations in files that are related, keep behavior identical, prove it with forge check, the relevant unit tests and forge verify --changed, and commit. Stop after that batch." } },
  { key: "github", title: "Pick up GitHub issues", text: "Every few hours, new issues with a label become one agent task that triages them together.", draft: { name: "GitHub issues", action: "github", everyHours: 3, label: "forge" } },
  { key: "patterns", title: "Spot repeated mistakes", text: "Weekly, an agent reviews recent commits for repeated anti-patterns and proposes rules. Nothing is changed.", draft: { name: "Weekly pattern review", action: "agent", at: "08:00", days: [1], prompt: "Review the commits of the last 7 days on this branch (git log -p). Find mistakes or workarounds that appear more than once (the same anti-pattern in several places). Do not change any code. Write each pattern to .forge/patterns.md with: the pattern, where it appears (files and commits), why it is a problem, and the lint rule that would catch it. Commit only that file with the message \"patterns: weekly review\". In your summary, list the patterns worth turning into rules." } },
  { key: "discover", title: "Find new pages", text: "Daily, add pages that appeared in the app to the feature map.", draft: { name: "Find new pages", action: "discover", at: "06:00" } },
]

const actionLabel: Record<Schedule["action"], string> = { verify: "Verify all", check: "Check", discover: "Find pages", agent: "Agent task", github: "GitHub issues" }

function when(s: Pick<Schedule, "at" | "days" | "everyHours">) {
  if (s.everyHours) return `every ${s.everyHours} h`
  const days = s.days.length && s.days.length < 7 ? s.days.map((d) => DAYS[d]).join(", ") : "daily"
  return `${days} at ${s.at}`
}

const at = (t: number | null) => (t ? new Date(t * 1000).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "—")

function Editor({ repoId, draft, onClose, onSaved }: { repoId: number; draft: Partial<Schedule> | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Partial<Schedule> | null>(draft)
  const [error, setError] = useState<string | null>(null)
  const f = form
  const timing = f?.everyHours ? "interval" : "time"
  const save = async () => {
    if (!f) return
    setError(null)
    const body = { id: f.id ?? "", repo: "", name: f.name ?? "", action: f.action ?? "verify", prompt: f.prompt ?? "", at: timing === "time" ? (f.at ?? "07:00") : null, days: f.days ?? [], everyHours: timing === "interval" ? Number(f.everyHours) : null, label: f.label ?? null, enabled: f.enabled ?? true }
    try {
      if (f.id) await put(`/api/schedules/${f.id}`, body)
      else await post(`/api/repos/${repoId}/schedules`, body)
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Dialog open={Boolean(draft)} onClose={onClose} title={f?.id ? "Edit automation" : "New automation"}>
      {f && (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <Input label="Name" value={f.name ?? ""} onChange={(e) => setForm({ ...f, name: e.target.value })} />
          <Select label="What it does" value={f.action ?? "verify"} onChange={(e) => setForm({ ...f, action: e.target.value as Schedule["action"] })} options={Object.entries(actionLabel).map(([value, label]) => ({ value, label }))} />
          {f.action === "agent" && <Textarea label="Agent task" rows={5} value={f.prompt ?? ""} onChange={(e) => setForm({ ...f, prompt: e.target.value })} />}
          {f.action === "github" && <Input label="Issue label" value={f.label ?? ""} onChange={(e) => setForm({ ...f, label: e.target.value })} hint="Open issues with this label in the repository's GitHub origin, read with your gh login. Forge never comments on GitHub." />}
          <Select label="When" value={timing} onChange={(e) => setForm(e.target.value === "interval" ? { ...f, everyHours: f.everyHours ?? 3, at: null } : { ...f, everyHours: null, at: f.at ?? "07:00" })} options={[{ value: "time", label: "At a time of day" }, { value: "interval", label: "Every few hours" }]} />
          {timing === "time" ? (
            <div className="grid gap-3">
              <Input label="Time (this machine's clock)" type="time" value={f.at ?? "07:00"} onChange={(e) => setForm({ ...f, at: e.target.value })} />
              <fieldset className="grid gap-2">
                <legend className="mb-1.5 text-[11px] text-muted uppercase">Days (none = every day)</legend>
                <div className="flex flex-wrap gap-1">
                  {DAYS.map((d, i) => {
                    const on = (f.days ?? []).includes(i)
                    return (
                      <button key={d} type="button" aria-pressed={on} onClick={() => setForm({ ...f, days: on ? (f.days ?? []).filter((x) => x !== i) : [...(f.days ?? []), i].sort() })} className={cn("h-8 w-11 border text-xs transition-colors focus-visible:outline-2 focus-visible:outline-flame", on ? "border-ember bg-ember/15 text-flame" : "border-line bg-bg text-muted hover:border-line-strong hover:text-ink")}>{d}</button>
                    )
                  })}
                </div>
              </fieldset>
            </div>
          ) : (
            <Input label="Every (hours)" type="number" min={1} max={168} value={String(f.everyHours ?? 3)} onChange={(e) => setForm({ ...f, everyHours: Number(e.target.value) })} />
          )}
          <ErrorNote error={error} />
          <Button type="submit">Save automation</Button>
        </form>
      )}
    </Dialog>
  )
}

export function Automations({ repo, reload }: RepoProps) {
  const list = usePoll(() => api<Schedule[]>(`/api/repos/${repo.id}/schedules`), 10000, `sched-${repo.id}`)
  const [draft, setDraft] = useState<Partial<Schedule> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const act = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
      await list.reload()
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const toggle = (s: Schedule, enabled: boolean) => act(() => put(`/api/schedules/${s.id}`, { ...s, enabled }))
  const items = list.data ?? []

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
      <section className="grid content-start gap-2">
        <h2 className="text-xs font-bold uppercase">Automations</h2>
        <ErrorNote error={error ?? list.error} />
        {list.data && items.length === 0 && <Empty>Nothing runs on its own yet. Start from a template on the right.</Empty>}
        {items.length > 0 && (
          <ul className="grid gap-px border border-line bg-line">
            {items.map((s) => (
              <li key={s.id} className="grid gap-3 bg-surface p-4 md:grid-cols-[1fr_auto] md:items-center">
                <div className="grid min-w-0 gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold">{s.name}</span>
                    <Badge>{actionLabel[s.action]}</Badge>
                    {!s.enabled && <Badge>paused</Badge>}
                  </div>
                  <span className="text-xs text-muted">{when(s)} · next {s.enabled ? at(s.nextRun) : "—"} · last {s.lastRun ? ago(s.lastRun) : "never"}{s.lastJob ? <> · <a className="text-flame underline-offset-4 hover:underline" href={s.action === "agent" || s.action === "github" ? href.repo(repo.id, "agents", s.lastJob) : href.repo(repo.id, "overview")}>last run</a></> : null}</span>
                  {s.lastNote && <span className={cn("text-xs", /fail|error|cannot|budget/i.test(s.lastNote) ? "text-danger" : "text-muted")}>{s.lastNote}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Switch checked={s.enabled} onCheckedChange={(on) => void toggle(s, on)} label={s.enabled ? "On" : "Off"} />
                  <Button size="sm" variant="secondary" onClick={() => void act(() => post(`/api/schedules/${s.id}/run`, {}))}>Run now</Button>
                  <Button size="sm" variant="ghost" onClick={() => setDraft(s)}>Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => void act(() => del(`/api/schedules/${s.id}`))}>Remove</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Card title="Add from a template">
        <ul className="grid gap-3">
          {TEMPLATES.map((t) => (
            <li key={t.key} className="grid gap-2 border border-line bg-bg p-3">
              <span className="text-sm font-bold">{t.title}</span>
              <span className="text-xs text-muted">{t.text}</span>
              <Button size="sm" variant="ghost" onClick={() => setDraft({ enabled: true, days: [], ...t.draft })}>Set up</Button>
            </li>
          ))}
          <li><Button size="sm" variant="ghost" className="w-full" onClick={() => setDraft({ name: "", action: "agent", at: "09:00", days: [], enabled: true })}>Blank automation</Button></li>
        </ul>
      </Card>
      <Editor key={draft ? JSON.stringify(draft) : "none"} repoId={repo.id} draft={draft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); void list.reload() }} />
    </div>
  )
}
