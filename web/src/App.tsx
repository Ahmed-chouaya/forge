import { useState } from "react"
import { Button, Dialog, FireMark, Input, Switch, Textarea, cn } from "./pyre"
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
  const navLink = (active: boolean) =>
    cn(
      "flex h-9 items-center justify-between gap-2 border-l-2 px-3 text-[13px] transition-colors duration-150",
      "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame",
      active ? "border-flame bg-surface-2 text-ink" : "border-transparent text-muted hover:bg-surface hover:text-ink",
    )
  const running = (root: string) => (jobs.data ?? []).some((j) => j.repo === root && j.status === "running")

  return (
    <div className="grid min-h-screen grid-cols-1 md:grid-cols-[248px_1fr]">
      <aside className="flex flex-col gap-6 border-b border-line bg-bg px-3 py-5 md:sticky md:top-0 md:h-screen md:border-r md:border-b-0">
        <a href="#/" className="flex items-center gap-2 px-3 font-display text-base text-ink uppercase focus-visible:outline-2 focus-visible:outline-flame">
          <FireMark size={18} />Forge
        </a>
        <nav className="grid gap-px" aria-label="Main">
          <a href={href.inbox} className={navLink(route.page === "inbox")}>
            Inbox
            {inboxCount > 0 && <span className="border border-ember bg-ember/15 px-1.5 text-[11px] text-flame tabular-nums">{inboxCount}</span>}
          </a>
          <a href={href.settings} className={navLink(route.page === "settings")}>App settings</a>
          <a href={href.pyre} className={navLink(route.page === "pyre")}>Design system</a>
        </nav>
        <div className="grid min-h-0 gap-2">
          <span className="px-3 text-[11px] text-muted uppercase">Repositories</span>
          <nav className="grid gap-px overflow-y-auto" aria-label="Repositories">
            {(repos.data ?? []).map((r) => (
              <a key={r.root} href={href.repo(r.id)} className={navLink(route.page === "repo" && route.repo === r.id)} title={r.root}>
                <span className="truncate">{r.name}</span>
                {!r.exists ? <span className="text-[11px] text-danger">missing</span> : running(r.root) || r.team?.running ? <FireMark size={10} /> : r.stats?.lastRun ? <span className={cn("size-2 shrink-0", r.stats.lastRun.ok ? "bg-success" : "bg-danger")} aria-label={r.stats.lastRun.ok ? "last run passed" : "last run failed"} /> : null}
              </a>
            ))}
          </nav>
          <div className="mx-3 grid gap-1">
            <Button variant="ghost" size="sm" onClick={() => setCreating(true)}>New project</Button>
            <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>Add repository</Button>
          </div>
        </div>
        <ErrorNote error={repos.error && "The forge app is not reachable. Is forge-app running?"} />
      </aside>
      <main className="min-w-0 px-4 py-6 md:px-8 md:py-8">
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
      </main>
      <NewProject open={creating} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); void repos.reload(); location.hash = href.repo(id, "team") }} />
      <AddRepo open={adding} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); void repos.reload(); location.hash = href.repo(id) }} />
    </div>
  )
}
