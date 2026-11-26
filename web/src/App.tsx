import { useState } from "react"
import { Button, Dialog, FireMark, Input, cn } from "./pyre"
import { api, post, type Job, type Repo } from "./api"
import { usePoll } from "./hooks/usePoll"
import { href, useRoute } from "./hooks/useRoute"
import { ErrorNote, Empty, PageTitle } from "./ui/bits"
import { RepoView } from "./views/RepoView"
import { Inbox, inboxItems } from "./views/Inbox"
import { AppSettings } from "./views/AppSettings"
import { Login } from "./views/Login"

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

function Home({ repos, onAdd }: { repos: Repo[] | null; onAdd: () => void }) {
  return (
    <div className="grid max-w-3xl gap-8">
      <PageTitle eyebrow="Quality environment for AI coding agents" title="Forge" />
      <p className="max-w-[62ch] text-sm text-muted">
        Agents write the code. Forge makes the codebase keep them honest: a lint ratchet that only lets debt go down, real-browser verification with screenshots and video, a stop hook that will not let an agent finish unverified work, and rules made from your corrections.
      </p>
      {repos && repos.length === 0 ? (
        <div className="grid gap-4">
          <Empty>No repositories yet.</Empty>
          <Button onClick={onAdd}>Add your first repository</Button>
        </div>
      ) : (
        <p className="text-sm text-muted">Pick a repository on the left.</p>
      )}
    </div>
  )
}

export function App() {
  const route = useRoute()
  const [adding, setAdding] = useState(false)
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
        </nav>
        <div className="grid min-h-0 gap-2">
          <span className="px-3 text-[11px] text-muted uppercase">Repositories</span>
          <nav className="grid gap-px overflow-y-auto" aria-label="Repositories">
            {(repos.data ?? []).map((r) => (
              <a key={r.root} href={href.repo(r.id)} className={navLink(route.page === "repo" && route.repo === r.id)} title={r.root}>
                <span className="truncate">{r.name}</span>
                {!r.exists ? <span className="text-[11px] text-danger">missing</span> : running(r.root) ? <FireMark size={10} /> : r.stats?.lastRun ? <span className={cn("size-2 shrink-0", r.stats.lastRun.ok ? "bg-success" : "bg-danger")} aria-label={r.stats.lastRun.ok ? "last run passed" : "last run failed"} /> : null}
              </a>
            ))}
          </nav>
          <Button variant="ghost" size="sm" className="mx-3" onClick={() => setAdding(true)}>Add repository</Button>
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
        ) : (
          <Home repos={repos.data} onAdd={() => setAdding(true)} />
        )}
      </main>
      <AddRepo open={adding} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); void repos.reload(); location.hash = href.repo(id) }} />
    </div>
  )
}
