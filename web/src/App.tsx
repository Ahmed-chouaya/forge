import { useEffect, useState } from "react"
import { AppShell, Icon, Banner, Button, Checkbox, Dialog, EmptyState, ErrorNote, Input, SidebarLink, SidebarSection, Switch, Textarea } from "./pyre"
import { api, post, type AppSettings as Settings, type ChatSummary, type Company, type Job, type Models, type Repo } from "./api"
import { ModelPicker } from "./ui/ModelPicker"
import { usePoll } from "./hooks/usePoll"
import { href, useRoute } from "./hooks/useRoute"
import { RepoView } from "./views/RepoView"
import { Inbox, inboxItems } from "./views/Inbox"
import { AppSettings } from "./views/AppSettings"
import { trayCount } from "./session"
import { PyreGallery } from "./views/PyreGallery"
import { ChatHome, ORCHESTRATOR } from "./views/Chat"
import { Headquarters } from "./views/Headquarters"
import { Department } from "./views/Department"
import { entries } from "./ui/company"
import { StoppedContext } from "./ui/useStopped"

function AddRepo({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: number) => void }) {
  const [path, setPath] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await post<{ id: number }>("/api/repos", { path })
      setPath("")
      onAdded(res.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Add a repository">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <Input label="Folder" placeholder="~/Projects/my-app" value={path} onChange={(e) => setPath(e.target.value)} hint="Any folder inside a git repository. Forge sets it up (config, rules, agent skill, lint baseline) if it is new." autoFocus />
        <ErrorNote error={error} />
        <Button type="submit" lit={!busy} disabled={!path.trim() || busy}>{busy ? "Adding…" : "Add repository"}</Button>
      </form>
    </Dialog>
  )
}

function NewProject({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: number) => void }) {
  const [name, setName] = useState("")
  const [brief, setBrief] = useState("")
  // Starts from the projects folder in App settings.
  const settings = usePoll(() => api<Settings>("/api/settings"), 0, "settings-new-project")
  const [folder, setParent] = useState<string | null>(null)
  const parent = folder ?? settings.data?.projectsFolder ?? "~/Projects"
  const [models, setModels] = useState<Models>({ lead: "", worker: "", verifier: "", reviewer: "" })
  const [start, setStart] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ready = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(name) && brief.trim().length >= 20
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await post<{ id: number }>("/api/projects", { name, brief, parent, models, start })
      setName("")
      setBrief("")
      onCreated(res.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="New project">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" placeholder="habit-tracker" value={name} onChange={(e) => setName(e.target.value)} hint="Letters, digits, - and _." autoFocus />
          <Input label="In folder" value={parent} onChange={(e) => setParent(e.target.value)} />
        </div>
        <Textarea label="Brief" rows={7} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="What to build, for whom, what matters most, what is out of scope. The lead plans from this and picks the stack unless you name one." />
        <ModelPicker label="Lead" value={models.lead} onChange={(lead) => setModels({ ...models, lead })} hint="Plans, reports to you, asks only real decisions." />
        <div className="grid gap-4 sm:grid-cols-2">
          <ModelPicker label="Workers" value={models.worker} onChange={(worker) => setModels({ ...models, worker })} />
          <ModelPicker label="Verifier" value={models.verifier} onChange={(verifier) => setModels({ ...models, verifier })} />
        </div>
        <Switch checked={start} onCheckedChange={setStart} label="Start the team right away (3 agents at once, full permissions, merges what passes)" />
        <ErrorNote error={error} />
        <Button type="submit" lit={ready && !busy} disabled={!ready || busy}>{busy ? "Creating…" : "Create project"}</Button>
      </form>
    </Dialog>
  )
}

export function App() {
  const route = useRoute()
  const [adding, setAdding] = useState(false)
  const [creating, setCreating] = useState(false)
  const repos = usePoll(() => api<Repo[]>("/api/repos"), 5000, "repos")
  const jobs = usePoll(() => api<Job[]>("/api/jobs"), 3000, "jobs")
  const chats = usePoll(() => api<ChatSummary[]>("/api/chats"), 4000, "chats")
  const schedules = usePoll(() => api<Parameters<typeof inboxItems>[2]>("/api/schedules"), 15000, "schedules")
  const company = usePoll(() => api<Company>("/api/company"), 15000, "company")
  const inboxCount = inboxItems(repos.data ?? [], jobs.data ?? [], schedules.data ?? []).length
  const stop = useStop()
  // The open department stays in sight in the sidebar's own scroll.
  const activeDept = route.page === "dept" ? route.id : null
  useEffect(() => {
    if (activeDept) document.querySelector('nav[aria-label="Departments"] [aria-current="page"]')?.scrollIntoView({ block: "nearest" })
    trayCount(inboxCount)
  }, [activeDept, company.data, inboxCount])
  const running = (root: string) => (jobs.data ?? []).some((j) => j.repo === root && j.status === "running")
  const repoGlyph = (r: Repo) => (running(r.root) || r.team?.running ? "building" : !r.stats?.lastRun ? "idle" : r.stats.lastRun.ok ? "done" : "stuck")

  const working = (jobs.data ?? []).filter((j) => j.status === "running").length
  const departments = entries(company.data)
  const section: [string, string] = route.page === "repo" ? [repos.data?.[route.repo]?.name ?? "Repository", route.tab.charAt(0).toUpperCase() + route.tab.slice(1)]
    : route.page === "hq" ? ["Forge", "Headquarters"]
    : route.page === "dept" ? ["Departments", departments.find((d) => d.id === route.id)?.name ?? "Department"]
    : route.page === "pyre" ? ["Design system", "Overview"]
    : route.page === "settings" ? ["Forge", "App settings"]
    : route.page === "inbox" ? ["Forge", "Needs you"]
    : ["Chats", route.page === "chat" ? ORCHESTRATOR : "New chat"]
  const sidebar = (
    <>
      <div className="mx-1 grid shrink-0 gap-2">
        {/* Pinned near the top, so it is never below every chat and project. */}
        <StopEverything stop={stop} />
      </div>
      <SidebarSection>
        <SidebarLink icon="grid" href={href.hq} active={route.page === "hq"}>Headquarters</SidebarLink>
      </SidebarSection>
      <SidebarSection label={ORCHESTRATOR} className="scrollbar-none max-h-60 min-h-16 overflow-y-auto">
        <SidebarLink icon="plus" href={href.newChat} active={route.page === "home"}>New chat</SidebarLink>
        {(chats.data ?? []).slice(0, 12).map((c) => (
          <SidebarLink key={c.id} href={href.chat(c.id)} active={route.page === "chat" && route.id === c.id} icon={c.busy ? undefined : "chat"} glyph={c.busy ? "thinking" : undefined}>{c.title}</SidebarLink>
        ))}
      </SidebarSection>
      <SidebarSection>
        <SidebarLink href={href.inbox} active={route.page === "inbox"} glyph={inboxCount > 0 ? "waiting" : "idle"} trailing={inboxCount > 0 && <span className="rounded border border-flame/25 bg-ember/15 px-1.5 text-label text-flame tabular-nums">{inboxCount}</span>}>Needs you</SidebarLink>
      </SidebarSection>
      <SidebarSection label="Departments" className="min-h-40 overflow-y-auto">
        {departments.map((e) => (
          <SidebarLink key={e.id} href={href.dept(e.id)} active={route.page === "dept" && route.id === e.id} glyph={e.record && !e.record.enabled ? "idle" : "done"}>{e.name}</SidebarLink>
        ))}
      </SidebarSection>
      <SidebarSection label="Projects" className="scrollbar-none min-h-16 overflow-y-auto">
        {(repos.data ?? []).map((r) => (
          <SidebarLink key={r.root} href={href.repo(r.id)} active={route.page === "repo" && route.repo === r.id} glyph={r.exists ? repoGlyph(r) : "stuck"} trailing={!r.exists && <span className="text-label text-danger">missing</span>}>{r.name}</SidebarLink>
        ))}
      </SidebarSection>
      <div className="mx-1 grid shrink-0 gap-2">
        <Button variant="ghost" size="sm" onClick={() => setCreating(true)}><Icon name="plus" />New project</Button>
        <Button variant="ghost" size="sm" onClick={() => setAdding(true)}><Icon name="folder" />Add repository</Button>
      </div>
      <ErrorNote error={repos.error && "The forge app is not reachable. Is forge-app running?"} />
      <SidebarSection className="mt-auto shrink-0 border-t border-line pt-3">
        <SidebarLink icon="settings" href={href.settings} active={route.page === "settings"}>App settings</SidebarLink>
        <SidebarLink icon="grid" href={href.pyre} active={route.page === "pyre"}>Design system</SidebarLink>
      </SidebarSection>
    </>
  )

  return (
    <StoppedContext.Provider value={stop.stopped}>
    <AppShell location={section} sidebar={sidebar} fill={route.page === "chat"}>
        <StoppedBanner stop={stop} />
        {route.page === "repo" && repos.data?.[route.repo] ? (
          <RepoView key={route.repo} repo={repos.data[route.repo]!} route={route} jobs={(jobs.data ?? []).filter((j) => j.repo === repos.data![route.repo]!.root)} reload={() => { void repos.reload(); void jobs.reload() }} />
        ) : route.page === "repo" && repos.data ? (
          <EmptyState>That repository is not registered. <a className="text-flame underline" href={href.hq}>Go to Headquarters</a></EmptyState>
        ) : route.page === "inbox" ? (
          <Inbox repos={repos.data ?? []} jobs={jobs.data ?? []} schedules={schedules.data ?? []} reload={() => { void jobs.reload(); void schedules.reload() }} />
        ) : route.page === "settings" ? (
          <AppSettings />
        ) : route.page === "pyre" ? (
          <PyreGallery />
        ) : route.page === "hq" ? (
          <Headquarters company={company.data} error={company.error} repos={repos.data ?? []} inboxCount={inboxCount} working={working} />
        ) : route.page === "dept" ? (
          <Department key={route.id} id={route.id} company={company.data} repos={repos.data ?? []} reload={company.reload} />
        ) : (
          <ChatHome id={route.page === "chat" ? route.id : undefined} inboxCount={inboxCount} working={working} />
        )}
    </AppShell>
      <NewProject open={creating} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); void repos.reload(); location.hash = href.repo(id, "team") }} />
      <AddRepo open={adding} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); void repos.reload(); location.hash = href.repo(id) }} />
    </StoppedContext.Provider>
  )
}

// What the stop did is kept by the server with the stopped state, so every tab says the same until Start again.
type StopState = { stopped: boolean; cancelled?: number | null; leftRunning?: number | null }
type Stop = StopState & { reload: () => Promise<void> }

function useStop(): Stop {
  const state = usePoll(() => api<StopState>("/api/stop-all"), 5000, "stopped")
  return { ...state.data, stopped: Boolean(state.data?.stopped), reload: state.reload }
}

const agents = (n: number) => `${n} agent${n === 1 ? "" : "s"}`

// The banner's second sentence: what the stop did to the agents that were running then.
function stopNote({ cancelled, leftRunning }: StopState): string {
  const out: string[] = []
  if (cancelled) out.push(`The stop cancelled ${agents(cancelled)}.`)
  if (leftRunning) out.push(`It left ${agents(leftRunning)} running: they finish what they are doing, and their merges wait for Start again.`)
  if (!out.length && cancelled === 0) out.push("No agent was running.")
  return out.join(" ")
}

// The sidebar's Stop everything button and its confirmation. Hidden while stopped: the banner takes over.
function StopEverything({ stop }: { stop: Stop }) {
  const [asking, setAsking] = useState(false)
  const [cancel, setCancel] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = async () => {
    setError(null)
    try {
      await post("/api/stop-all", { cancel })
      setAsking(false)
      await stop.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  if (stop.stopped) return null
  return (
    <div className="contents" onClick={(e) => e.stopPropagation()}>
      <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>Stop everything</Button>
      <Dialog open={asking} onClose={() => setAsking(false)} title="Stop everything">
        <p>No new agent, automation or merge starts until you press Start again. Your own chats and buttons still work.</p>
        <label className="flex items-center gap-2"><Checkbox checked={cancel} onChange={(e) => setCancel(e.target.checked)} />Also stop the agents running now</label>
        <ErrorNote error={error} />
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void act()}>Stop everything</Button>
          <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>Keep going</Button>
        </div>
      </Dialog>
    </div>
  )
}

// The stopped state at the top of every page, with Start again (which asks first: it restarts everything at once).
function StoppedBanner({ stop }: { stop: Stop }) {
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!stop.stopped) return null
  const start = async () => {
    setError(null)
    try {
      await post("/api/start-all", {})
      setAsking(false)
      await stop.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const note = stopNote(stop)
  return (
    <div className="mb-6 grid gap-2">
      <Banner tone="waiting" title="Stopped" action={<Button variant="secondary" size="sm" onClick={() => setAsking(true)}>Start again</Button>}>
        No new agents, automations or merges until you start again.{note && ` ${note}`}
      </Banner>
      <ErrorNote error={error} />
      <Dialog open={asking} onClose={() => setAsking(false)} title="Start again">
        <p>Teams pick up their work, automations run on their schedules again, and forge merges what passed. Everything that waited starts at once.</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void start()}>Start again</Button>
          <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>Stay stopped</Button>
        </div>
      </Dialog>
    </div>
  )
}
