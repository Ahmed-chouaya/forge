import { useState } from "react"
import { AppShell, Button, Dialog, Input, SidebarLink, SidebarSection, Switch, Textarea } from "./pyre"
import { api, post, type Job, type Models, type Repo } from "./api"
import { ModelPicker } from "./ui/ModelPicker"
import { usePoll } from "./hooks/usePoll"
import { href, useRoute } from "./hooks/useRoute"
import { ErrorNote, Empty, PageTitle } from "./ui/bits"
import { RepoView } from "./views/RepoView"
import { Inbox, inboxItems } from "./views/Inbox"
import { AppSettings } from "./views/AppSettings"
import { Login } from "./views/Login"
import { PyreGallery } from "./views/PyreGallery"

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
  const [parent, setParent] = useState("~/Projects")
  const [models, setModels] = useState<Models>({ lead: "", worker: "", verifier: "" })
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

function Home({ repos, onAdd, onNew }: { repos: Repo[] | null; onAdd: () => void; onNew: () => void }) {
  return (
    <div className="grid max-w-3xl gap-8">
      <PageTitle eyebrow="Quality environment for AI coding agents" title="Forge" />
      <p className="max-w-[62ch] text-sm text-muted">
        Agents write the code. Forge makes the codebase keep them honest: a lint ratchet that only lets debt go down, real-browser verification with screenshots and video, a stop hook that will not let an agent finish unverified work, and rules made from your corrections.
      </p>
      {repos && repos.length === 0 ? (
        <div className="grid gap-4">
          <Empty>No repositories yet.</Empty>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onNew}>Start a new project</Button>
            <Button variant="secondary" onClick={onAdd}>Add an existing repository</Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          <p className="text-sm text-muted">Pick a repository on the left, or start a new project from a brief: a team of agents plans it, builds it, verifies it and reports to you.</p>
          <Button variant="secondary" className="justify-self-start" onClick={onNew}>New project</Button>
        </div>
      )}
    </div>
  )
}

export function App() {
  const route = useRoute()
  const [adding, setAdding] = useState(false)
  const [creating, setCreating] = useState(false)
  const repos = usePoll(() => api<Repo[]>("/api/repos"), 5000, "repos")
  const jobs = usePoll(() => api<Job[]>("/api/jobs"), 3000, "jobs")
  const schedules = usePoll(() => api<Parameters<typeof inboxItems>[2]>("/api/schedules"), 15000, "schedules")
  const inboxCount = inboxItems(repos.data ?? [], jobs.data ?? [], schedules.data ?? []).length
  if (repos.error === "login required") return <Login onDone={() => { void repos.reload(); void jobs.reload() }} />
  const running = (root: string) => (jobs.data ?? []).some((j) => j.repo === root && j.status === "running")
  const repoGlyph = (r: Repo) => (running(r.root) || r.team?.running ? "building" : !r.stats?.lastRun ? "idle" : r.stats.lastRun.ok ? "done" : "stuck")

  const sidebar = (
    <>
      <SidebarSection label="Main">
        <SidebarLink href={href.inbox} active={route.page === "inbox"} trailing={inboxCount > 0 && <span className="border border-ember bg-ember/15 px-1.5 text-label text-flame tabular-nums">{inboxCount}</span>}>Inbox</SidebarLink>
        <SidebarLink href={href.settings} active={route.page === "settings"}>App settings</SidebarLink>
        <SidebarLink href={href.pyre} active={route.page === "pyre"}>Design system</SidebarLink>
      </SidebarSection>
      <SidebarSection label="Repositories" className="min-h-0 overflow-y-auto">
        {(repos.data ?? []).map((r) => (
          <SidebarLink key={r.root} href={href.repo(r.id)} active={route.page === "repo" && route.repo === r.id} glyph={r.exists ? repoGlyph(r) : "stuck"} trailing={!r.exists && <span className="text-label text-danger">missing</span>}>{r.name}</SidebarLink>
        ))}
      </SidebarSection>
      <div className="mx-3 grid gap-1">
        <Button variant="ghost" size="sm" onClick={() => setCreating(true)}>New project</Button>
        <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>Add repository</Button>
      </div>
      <ErrorNote error={repos.error && "The forge app is not reachable. Is forge-app running?"} />
    </>
  )

  return (
    <>
    <AppShell sidebar={sidebar}>
        {route.page === "repo" && repos.data?.[route.repo] ? (
          <RepoView key={route.repo} repo={repos.data[route.repo]!} route={route} jobs={(jobs.data ?? []).filter((j) => j.repo === repos.data![route.repo]!.root)} reload={() => { void repos.reload(); void jobs.reload() }} />
        ) : route.page === "repo" && repos.data ? (
          <Empty>That repository is not registered. <a className="text-flame underline" href="#/">Go home</a></Empty>
        ) : route.page === "inbox" ? (
          <Inbox repos={repos.data ?? []} jobs={jobs.data ?? []} schedules={schedules.data ?? []} reload={() => { void jobs.reload(); void schedules.reload() }} />
        ) : route.page === "settings" ? (
          <AppSettings />
        ) : route.page === "pyre" ? (
          <PyreGallery />
        ) : (
          <Home repos={repos.data} onAdd={() => setAdding(true)} onNew={() => setCreating(true)} />
        )}
    </AppShell>
      <NewProject open={creating} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); void repos.reload(); location.hash = href.repo(id, "team") }} />
      <AddRepo open={adding} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); void repos.reload(); location.hash = href.repo(id) }} />
    </>
  )
}
