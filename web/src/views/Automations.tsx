import { useState } from "react"
import { Badge, Button, Card, Dialog, EmptyState, ErrorNote, Input, List, ListRow, Select, Switch, Textarea } from "../pyre"
import { api, del, post, put, type Company, type Tracker, type AppSettings } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { ago } from "../ui/format"
import type { RepoProps } from "./RepoView"

const TRIGGERS = {
  "main-failed": { label: "Main fails a check or verification", limit: 3, dept: "maintenance", action: "lead" },
  "task-stuck": { label: "A task is stuck", limit: 5, dept: "maintenance", action: "lead" },
  "issue-labelled": { label: "A GitHub issue gets the label", limit: 10, dept: "support", action: "github" },
  "tracker-alert": { label: "New errors in the error tracker", limit: 5, dept: "support", action: "lead" },
} as const
type Trigger = keyof typeof TRIGGERS

export type Schedule = {
  on?: Trigger | null
  fired?: number[]
  armed?: number
  id: string
  repo: string
  name: string
  action: "verify" | "check" | "discover" | "agent" | "github" | "research" | "lead" | "briefing"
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
  // The department of a research, lead or github routine, and "chief" when the chief of staff made it.
  dept?: string | null
  by?: string | null
}

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

// A routine's last note on its own wrapping line, so a skip or failure reason reads in full on a phone.
export function Note({ text }: { text: string | null | undefined }) {
  if (!text) return null
  return <span className={`block whitespace-normal [overflow-wrap:anywhere] ${text.startsWith("failed:") ? "text-danger" : ""}`}>{text}</span>
}

const TEMPLATES: { key: string; title: string; text: string; draft: Partial<Schedule> }[] = [
  { key: "verify", title: "Verify every page", text: "Each morning, open every feature on desktop and phone. A failure lands in the inbox.", draft: { name: "Morning verify", action: "verify", at: "07:00" } },
  { key: "daily", title: "Daily review", text: "Get up to five suggestions from yesterday’s commits each morning.", draft: { name: "Daily review", dept: "product", action: "research", at: "06:30", prompt: "Daily review. Read the commits of the last day (git log --since=yesterday) and the code they touch. Suggest up to 5 concrete improvements, each with the file and the evidence. You cannot see forge’s runs or board." } },
  { key: "upgrade", title: "Upgrade dependencies", text: "Each Monday, ask the lead to plan upgrades from the lock files.", draft: { name: "Upgrade dependencies", dept: "maintenance", action: "lead", at: "09:00", days: [1], prompt: "Plan dependency upgrades from the lock files. Group patch and minor upgrades together and plan one task per major upgrade. Require checks and tests to pass. Ask the owner about any upgrade that needs a product decision." } },
  { key: "flaky", title: "Find flaky tests", text: "Each Wednesday, look for tests that passed on a retry.", draft: { name: "Find flaky tests", dept: "maintenance", action: "lead", at: "09:00", days: [3], prompt: "Find tests that failed and later passed without a related change. Read board verdicts and CI notes. Plan one task per flaky test to make it deterministic, proven by 20 consecutive passes." } },
  { key: "garden", title: "Garden lint debt", text: "Each night, ask the lead for one small cleanup with proof.", draft: { name: "Nightly gardening", action: "lead", dept: "maintenance", at: "02:00", prompt: "Plan one small task for the lint rule with the most debt that can be fixed mechanically and safely. Fix up to 10 violations in related files, behaviour unchanged, proven by forge check and the tests." } },
  { key: "main", title: "Fix main when it fails", text: "Recheck a failed Check or Verify run. Pair with a nightly check to watch main.", draft: { name: "Main check", action: "lead", on: "main-failed", dept: "maintenance" } },
  { key: "errors", title: "Errors from the error tracker", text: "Send new Sentry errors with at least five events to the lead.", draft: { name: "New errors", action: "lead", on: "tracker-alert", dept: "support" } },
  { key: "github", title: "Pick up GitHub issues", text: "Every few hours, new issues with a label go to the lead, who plans tasks from them.", draft: { name: "GitHub issues", action: "github", everyHours: 3, label: "forge", dept: "support" } },
  { key: "patterns", title: "Spot repeated mistakes", text: "Weekly, an agent reviews recent commits for repeated anti-patterns and proposes rules. Nothing is changed.", draft: { name: "Weekly pattern review", action: "agent", at: "08:00", days: [1], prompt: "Review the commits of the last 7 days on this branch (git log -p). Find mistakes or workarounds that appear more than once (the same anti-pattern in several places). Do not change any code. Write each pattern to .forge/patterns.md with: the pattern, where it appears (files and commits), why it is a problem, and the lint rule that would catch it. Commit only that file with the message \"patterns: weekly review\". In your summary, list the patterns worth turning into rules." } },
  { key: "discover", title: "Find new pages", text: "Daily, add pages that appeared in the app to the feature map.", draft: { name: "Find new pages", action: "discover", at: "06:00" } },
]

const actionLabel: Record<Exclude<Schedule["action"], "briefing">, string> = { verify: "Verify all", check: "Check", discover: "Find pages", agent: "Agent task", github: "GitHub issues", research: "Start a department researcher", lead: "Message the lead" }
const label = (a: Schedule["action"]) => (a === "briefing" ? "Daily briefing" : actionLabel[a])
// Routines that belong to a department (a GitHub routine without one is Support and intake's).
const DEPT_ACTIONS: Schedule["action"][] = ["research", "lead", "github"]

export function when(s: Pick<Schedule, "at" | "days" | "everyHours" | "on">) {
  if (s.on) return TRIGGERS[s.on].label
  if (s.everyHours) return `every ${s.everyHours} h`
  const days = s.days.length && s.days.length < 7 ? s.days.map((d) => DAYS[d]).join(", ") : "daily"
  return `${days} at ${s.at}`
}

const at = (t: number | null) => (t ? new Date(t * 1000).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "not planned")

function Editor({ repoId, draft, onClose, onSaved }: { repoId: number; draft: Partial<Schedule> | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Partial<Schedule> | null>(draft)
  const [error, setError] = useState<string | null>(null)
  const company = usePoll(() => api<Company>("/api/company"), 30000, "company")
  const settings = usePoll(() => api<AppSettings>("/api/settings"), 0, "automation-settings")
  const tracker = usePoll(() => api<Tracker>("/api/tracker"), 0, "automation-tracker")
  const f = form
  const choose = (on: Trigger) => setForm({ ...f, on, action: TRIGGERS[on].action, dept: TRIGGERS[on].dept, days: [], at: null, everyHours: null, label: null, prompt: "" })
  const needsDept = DEPT_ACTIONS.includes(f?.action ?? "verify")
  const timing = f?.on ? "event" : f?.everyHours ? "interval" : "time"
  const save = async () => {
    if (!f) return
    setError(null)
    const body = { id: f.id ?? "", repo: "", name: f.name ?? "", action: f.action ?? "verify", on: f.on ?? null, prompt: f.on ? "" : f.prompt ?? "", at: timing === "time" ? (f.at ?? "07:00") : null, days: f.on ? [] : f.days ?? [], everyHours: timing === "interval" ? Number(f.everyHours) : null, label: f.label ?? null, enabled: f.enabled ?? true, dept: needsDept ? (f.dept || (f.action === "github" ? "support" : null)) : null }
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
          <Select label="When" value={timing} onChange={(e) => {
            const value = e.target.value
            if (value === "event") return choose("main-failed")
            setForm({ ...f, on: null, everyHours: value === "interval" ? f.everyHours ?? 3 : null, at: value === "time" ? f.at ?? "07:00" : null })
          }} options={[{ value: "time", label: "At a time of day" }, { value: "interval", label: "Every few hours" }, { value: "event", label: "When something happens" }]} />
          {f.on ? (
            <>
              <Select label="What happens" value={f.on} onChange={(e) => choose(e.target.value as Trigger)} options={Object.entries(TRIGGERS).map(([value, t]) => ({ value, label: t.label }))} hint={`At most ${TRIGGERS[f.on].limit} times in 24 hours.${f.on === "main-failed" ? " One fix of main at a time." : ""}`} />
              {settings.data && settings.data.fixReserve > 0 && settings.data.weeklyShare < 100 && <p className="text-muted">While a trigger is on, normal work stops {settings.data.fixReserve} points earlier in the weekly share (App settings).</p>}
              {f.on === "tracker-alert" && <Input label="Sentry project" placeholder="org/project" value={f.label ?? ""} onChange={(e) => setForm({ ...f, label: e.target.value })} hint={tracker.data?.tokenSet ? "Forge checks every five minutes. Existing alerts are skipped." : "Set up the error tracker in App settings first."} />}
            </>
          ) : <Select label="What it does" value={f.action ?? "verify"} onChange={(e) => setForm({ ...f, action: e.target.value as Schedule["action"] })} options={Object.entries(actionLabel).map(([value, label]) => ({ value, label }))} />}
          {needsDept && (
            <Select label="Department" value={f.dept || (f.action === "github" ? "support" : "")} onChange={(e) => setForm({ ...f, dept: e.target.value })} options={[...(f.action === "github" || f.dept ? [] : [{ value: "", label: "Choose a department" }]), ...(company.data?.departments ?? []).filter((d) => d.id !== "office").map((d) => ({ value: d.id, label: `${d.name} (${d.permission})` }))]} hint="It runs only while its department is on, covers this project and its permission allows it." />
          )}
          {f.action === "agent" && <Textarea label="Agent task" rows={5} value={f.prompt ?? ""} onChange={(e) => setForm({ ...f, prompt: e.target.value })} />}
          {f.action === "research" && <Textarea label="What to research" rows={4} value={f.prompt ?? ""} onChange={(e) => setForm({ ...f, prompt: e.target.value })} hint="A read-only researcher answers it; the result lands in this project's idea list, marked as outside text." />}
          {!f.on && f.action === "lead" && <Textarea label="Message to the lead" rows={4} value={f.prompt ?? ""} onChange={(e) => setForm({ ...f, prompt: e.target.value })} hint="The lead reads it as a department routine (not you) and plans tasks for the team." />}
          {f.action === "github" && <Input label="Issue label" value={f.label ?? ""} onChange={(e) => setForm({ ...f, label: e.target.value })} hint="Open issues with this label in the repository's GitHub origin, read with your gh login. Forge never comments on GitHub." />}
          {timing === "event" ? null : timing === "time" ? (
            <div className="grid gap-3">
              <Input label="Time (this machine's clock)" type="time" value={f.at ?? "07:00"} onChange={(e) => setForm({ ...f, at: e.target.value })} />
              <fieldset className="grid gap-2">
                <legend className="mb-1.5 text-label text-muted uppercase">Days (none means every day)</legend>
                <div className="flex flex-wrap gap-1">
                  {DAYS.map((d, i) => {
                    const on = (f.days ?? []).includes(i)
                    return (
                      <Button key={d} size="sm" variant={on ? "secondary" : "ghost"} aria-pressed={on} className={on ? "border-ember text-flame" : undefined} onClick={() => setForm({ ...f, days: on ? (f.days ?? []).filter((x) => x !== i) : [...(f.days ?? []), i].sort() })}>{d}</Button>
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
  const company = usePoll(() => api<Company>("/api/company"), 30000, "company")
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
    <div className="grid max-w-5xl gap-6">
      <ErrorNote error={error ?? list.error} />
      <Card flush title="Running on their own">
        {list.data && items.length === 0 ? <div className="p-4"><EmptyState>Nothing runs on its own yet. Start from one below.</EmptyState></div> : (
          <List className="border-0" label="Automations">
            {items.map((s) => {
              const failed = Boolean(s.lastNote?.startsWith("failed:"))
              const lastLink = s.action === "github" || s.action === "lead" ? (s.lastRun ? href.repo(repo.id, "team") : undefined) : s.lastJob ? (s.action === "agent" ? href.repo(repo.id, "runs", s.lastJob) : href.repo(repo.id, "runs")) : undefined
              const dept = DEPT_ACTIONS.includes(s.action) ? company.data?.departments.find((d) => d.id === (s.dept || "support"))?.name ?? s.dept : null
              return (
                <ListRow
                  key={s.id}
                  glyph={!s.enabled ? "idle" : failed ? "stuck" : s.lastRun ? "done" : "waiting"}
                  title={<span className="flex flex-wrap items-center gap-2">{s.name}<Badge>{s.on ? "Trigger" : label(s.action)}</Badge>{dept && <Badge>{dept}</Badge>}{s.by === "chief" && <Badge>made by the chief</Badge>}{!s.enabled && <Badge>paused</Badge>}</span>}
                  meta={<>{when(s)}. Next: {s.enabled ? s.on ? "on the event" : at(s.nextRun) : "paused"}. Last: {s.lastRun ? ago(s.lastRun) : "never"}{lastLink && <>, <a className="text-flame hover:underline" href={lastLink}>open it</a></>}.<Note text={s.lastNote} /></>}
                  actions={
                    <>
                      <Switch label={`${s.name} on`} labelHidden checked={s.enabled} onCheckedChange={(on) => void toggle(s, on)} />
                      <Button size="sm" variant="secondary" onClick={() => void act(() => post(`/api/schedules/${s.id}/run`, {}))}>Run now</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDraft(s)}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => void act(() => del(`/api/schedules/${s.id}`))}>Remove</Button>
                    </>
                  }
                />
              )
            })}
          </List>
        )}
      </Card>
      <Card flush title="Add one">
        <List className="border-0" label="Templates">
          {TEMPLATES.map((t) => <ListRow key={t.key} title={t.title} meta={t.text} actions={<Button size="sm" variant="ghost" onClick={() => setDraft({ enabled: true, days: [], ...t.draft })}>Set up</Button>} />)}
          <ListRow title="Blank automation" meta="Pick what it does and when." actions={<Button size="sm" variant="ghost" onClick={() => setDraft({ name: "", action: "agent", at: "09:00", days: [], enabled: true })}>Set up</Button>} />
        </List>
      </Card>
      <Editor key={draft ? JSON.stringify(draft) : "none"} repoId={repo.id} draft={draft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); void list.reload() }} />
    </div>
  )
}
