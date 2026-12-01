import { useState } from "react"
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorNote, Input, List, ListRow, PageHeader, SettingRow, Switch, useSaveQueue } from "../pyre"
import { api, post, put, type Company, type Department as Dept, type Repo } from "../api"
import { href } from "../hooks/useRoute"
import { ModelPicker } from "../ui/ModelPicker"
import { ago } from "../ui/format"
import { BUILTIN_IDS, entries, routinesOf, when } from "../ui/company"
import { Note, when as timing, type Schedule } from "./Automations"

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

// One department: its switch, model, projects and routines across projects. Office of the chief holds the briefing.
export function Department({ id, company, repos, reload }: { id: string; company: Company | null; repos: Repo[]; reload: () => Promise<void> }) {
  const { run, note } = useSaveQueue()
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const [time, setTime] = useState<string | null>(null)
  if (!company) return null
  const entry = entries(company).find((e) => e.id === id)
  if (!entry) return <EmptyState>There is no department {id}. <a className="text-flame underline" href={href.hq}>Go to Headquarters</a></EmptyState>
  const d = entry.record
  const list = routinesOf(company, id)
  const nameOf = (root: string) => repos.find((r) => r.root === root)?.name ?? root.split("/").at(-1) ?? root
  const idOf = (root: string) => repos.find((r) => r.root === root)?.id

  // Each change is made on the departments as they are now, so two quick changes never undo each other.
  const change = (field: string, f: (d: Dept) => Dept | null) =>
    void run(field, async () => {
      const fresh = await api<Company>("/api/company")
      const departments = fresh.departments.flatMap((x) => {
        if (x.id !== id) return [x]
        const y = f(x)
        return y ? [y] : []
      })
      await put("/api/company", { departments })
      await reload()
    })
  const act = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
      await reload()
    } catch (e) {
      setError(errorText(e))
    }
  }
  const briefing = list.find((s) => s.action === "briefing")
  const setBriefing = (field: string, patch: Partial<Schedule>) =>
    void run(field, async () => {
      const fresh = (await api<Company>("/api/company")).routines.office?.find((s) => s.action === "briefing")
      if (!fresh) throw new Error("the briefing routine is missing: restart forge to set it up again")
      await put("/api/schedules/briefing", { ...fresh, ...patch })
      await reload()
    })

  if (!d) {
    return (
      <div className="grid max-w-5xl gap-6">
        <PageHeader title={entry.name} sub={entry.purpose} />
        <Card>
          <p className="text-muted">This is what forge already does: it is always on and has no settings of its own. {id === "engineering" ? "Each project's team is on its Team tab." : id === "quality" ? "Each project's quality rules are on its Quality tab." : "Shipping beyond this machine comes in a later phase."}</p>
        </Card>
      </div>
    )
  }

  const repoList = d.repos === "all" ? null : d.repos
  return (
    <div className="grid max-w-5xl gap-6">
      <PageHeader title={d.name} sub={d.purpose} />
      <ErrorNote error={error} />
      <Card flush title="Settings" action={<Badge>{d.permission}</Badge>}>
        {id === "office" ? (
          <>
            <SettingRow name="Daily briefing" help="The chief writes a short briefing in the Briefing chat: what merged, what is in progress, what waits for you. It can only read." aside={note("enabled")}>
              {briefing ? <Switch label="Daily briefing" labelHidden checked={briefing.enabled} onCheckedChange={(enabled) => setBriefing("enabled", { enabled })} /> : <span className="text-muted">Set up when forge starts.</span>}
            </SettingRow>
            <SettingRow name="Time" help="This machine's clock. Saves when you leave the field." aside={note("at")}>
              {briefing && <Input label="Briefing time" type="time" className="max-w-40" value={time ?? briefing.at ?? "07:00"} onChange={(e) => setTime(e.target.value)} onBlur={() => { if (time) setBriefing("at", { at: time }); setTime(null) }} />}
            </SettingRow>
          </>
        ) : (
          <SettingRow name="On" help="While off, its routines are skipped and say why." aside={note("on")}>
            <Switch label={`${d.name} on`} labelHidden checked={d.enabled} onCheckedChange={(enabled) => change("on", (x) => ({ ...x, enabled }))} />
          </SettingRow>
        )}
        <SettingRow name="Model" help={id === "office" ? "The briefing's model. Empty: your default model." : "Used by its research routines. Lead and GitHub routines are answered by each project's lead on the team's own model."} aside={note("model")}>
          <ModelPicker value={d.model} onChange={(model) => change("model", (x) => ({ ...x, model }))} />
        </SettingRow>
        {id !== "office" && (
          <SettingRow name="Projects" help="Where its routines may run." aside={note("repos")}>
            <div className="grid gap-2">
              <Switch label="All projects" checked={!repoList} onCheckedChange={(all) => change("repos", (x) => ({ ...x, repos: all ? "all" : [] }))} />
              {repoList && repos.map((r) => (
                <label key={r.root} className="flex items-center gap-2">
                  <Checkbox checked={repoList.includes(r.root)} onChange={(e) => change("repos", (x) => {
                    const now = x.repos === "all" ? [] : x.repos
                    return { ...x, repos: e.target.checked ? [...now, r.root] : now.filter((p) => p !== r.root) }
                  })} />
                  {r.name}
                </label>
              ))}
            </div>
          </SettingRow>
        )}
      </Card>
      {id !== "office" && (
        <Card flush title="Routines">
          {list.length === 0 ? (
            <div className="p-4"><EmptyState>No routines yet. Add one in a project's Automations tab, or ask the chief of staff.</EmptyState></div>
          ) : (
            <List className="border-0" label={`${d.name} routines`}>
              {list.map((s) => {
                const repoId = idOf(s.repo)
                return (
                  <ListRow
                    key={s.id}
                    glyph={!s.enabled ? "idle" : s.lastNote?.startsWith("failed:") || s.lastNote?.startsWith("skipped:") ? "stuck" : s.lastRun ? "done" : "waiting"}
                    title={<span className="flex flex-wrap items-center gap-2">{s.name}<Badge>{nameOf(s.repo)}</Badge>{s.by === "chief" && <Badge>made by the chief</Badge>}</span>}
                    meta={<>{timing(s)}. Next: {s.enabled ? when(s.nextRun) : "paused"}. Last: {s.lastRun ? ago(s.lastRun) : "never"}.<Note text={s.lastNote} /></>}
                    actions={
                      <>
                        <Button size="sm" variant="secondary" aria-label={`Run ${s.name} now`} onClick={() => void act(() => post(`/api/schedules/${s.id}/run`, {}))}>Run now</Button>
                        {repoId !== undefined && <a className="text-label text-flame hover:underline" href={href.repo(repoId, "automations")}>Edit in {nameOf(s.repo)}</a>}
                      </>
                    }
                  />
                )
              })}
            </List>
          )}
        </Card>
      )}
      {id === "office" && briefing && (
        <Card flush title="Routines">
          <List className="border-0" label="Office of the chief routines">
            <ListRow glyph={briefing.enabled ? "done" : "idle"} title="Daily briefing" meta={<>Next: {briefing.enabled ? when(briefing.nextRun) : "off"}. Last: {briefing.lastRun ? ago(briefing.lastRun) : "never"}.<Note text={briefing.lastNote} /></>} actions={<Button size="sm" variant="secondary" aria-label="Run the briefing now" onClick={() => void act(() => post("/api/schedules/briefing/run", {}))}>Run now</Button>} />
          </List>
        </Card>
      )}
      {!BUILTIN_IDS.includes(id) && (
        <>
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setRemoving(true)}>Remove department</Button>
          <Dialog open={removing} onClose={() => setRemoving(false)} title={`Remove ${d.name}?`}>
            <p>Its routines stay in their projects but are skipped until you move them to another department.</p>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => {
                setRemoving(false)
                // Leaves the page only once the removal is saved; a refusal stays on this page.
                void act(async () => {
                  const fresh = await api<Company>("/api/company")
                  await put("/api/company", { departments: fresh.departments.filter((x) => x.id !== id) })
                  location.hash = href.hq
                })
              }}>Remove</Button>
              <Button variant="ghost" size="sm" onClick={() => setRemoving(false)}>Keep it</Button>
            </div>
          </Dialog>
        </>
      )}
    </div>
  )
}
