import { useState } from "react"
import { Button, Card, Textarea, cn } from "../pyre"
import { api, post, type AppSettings, type GitInfo, type Job, type JobDiff } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { ErrorNote, Empty, JobBadge, JobLog, ago } from "../ui/bits"
import { Markdown } from "../ui/Markdown"
import type { RepoProps } from "./RepoView"
import { ModelPicker } from "../ui/ModelPicker"

const modeText: Record<string, string> = {
  default: "Agents ask before every tool use, so headless runs stop at the first edit.",
  acceptEdits: "Agents edit files and run forge, npm, npx, node and git without asking.",
  bypassPermissions: "Agents run any command without asking.",
}

function Changes({ job }: { job: Job }) {
  const diff = usePoll(() => api<JobDiff>(`/api/jobs/${encodeURIComponent(job.id)}/diff`), job.status === "running" ? 5000 : 0, `diff-${job.id}-${job.status}-${job.review}`)
  const d = diff.data
  if (!job.worktree) return null
  if (d && !d.exists) return <p className="text-xs text-muted">Branch <span className="text-ink">{job.branch}</span> was {job.review === "merged" ? `merged into ${job.baseBranch}` : "removed"}.</p>
  return (
    <div className="grid gap-2">
      <span className="text-[11px] text-muted uppercase">Changes on {job.branch} · from {job.baseBranch}</span>
      {d?.committed ? <pre className="overflow-auto border border-line bg-bg p-3 text-xs">{d.committed}</pre> : <p className="text-xs text-muted">No commits yet.</p>}
      {(d?.commits ?? []).length > 0 && (
        <ul className="grid gap-1">
          {d!.commits!.map((c) => (
            <li key={c.sha} className="flex gap-3 text-xs"><span className="text-flame">{c.sha}</span><span className="min-w-0 flex-1 truncate">{c.subject}</span><span className="shrink-0 text-muted">{c.when}</span></li>
          ))}
        </ul>
      )}
      {(d?.uncommitted || (d?.untracked ?? 0) > 0) && <p className="text-xs text-danger">Uncommitted work in the worktree{d?.untracked ? ` (${d.untracked} new files)` : ""}: it will not be merged until the agent commits it.</p>}
    </div>
  )
}

function Review({ repoId, job, reload }: { repoId: number; job: Job; reload: () => void }) {
  const [note, setNote] = useState("")
  const [model, setModel] = useState(job.model ?? "")
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [refused, setRefused] = useState(false)
  const isolated = Boolean(job.worktree)
  const done = Boolean(job.review?.startsWith("merged")) || job.review === "discarded" || job.review === "approved"
  const act = async (action: string) => {
    setError(null)
    setMessage(null)
    try {
      const res = await post<{ job?: string; message?: string }>(`/api/jobs/${encodeURIComponent(job.id)}/review`, { action, note, model: action === "sendback" ? model : "" })
      setNote("")
      setConfirmDiscard(false)
      if (res.message) setMessage(res.message)
      reload()
      if (res.job) location.hash = href.repo(repoId, "agents", res.job)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg)
      setRefused(action === "approve" && msg.includes("will not merge it"))
    }
  }
  if (job.status === "running") return null
  return (
    <div className="grid gap-3 border-t border-line pt-4">
      <span className="text-[11px] text-muted uppercase">Your review</span>
      <Textarea label="Note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should change? Send back continues this agent's session; Make a rule turns the note into a lint rule for every future agent." />
      {!done && job.sessionId && <ModelPicker label="Send back on" value={model} onChange={setModel} hint="Another model or runtime picks up the same worktree with a handoff of what this agent did." />}
      <div className="flex flex-wrap gap-2">
        {!done && <Button variant="secondary" size="sm" onClick={() => void act("approve")}>{isolated ? `Merge into ${job.baseBranch ?? "base"}` : "Approve"}</Button>}
        {!done && <Button variant="secondary" size="sm" disabled={!note.trim() || !job.sessionId} onClick={() => void act("sendback")}>Send back</Button>}
        <Button variant="ghost" size="sm" disabled={!note.trim()} onClick={() => void act("rule")}>Make a rule</Button>
        {!done && !confirmDiscard && <Button variant="ghost" size="sm" onClick={() => (isolated ? setConfirmDiscard(true) : void act("dismiss"))}>{isolated ? "Discard" : "Dismiss"}</Button>}
        {confirmDiscard && (
          <>
            <Button variant="ghost" size="sm" className="text-danger" onClick={() => void act("dismiss")}>Throw away {job.branch}</Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(false)}>Keep it</Button>
          </>
        )}
      </div>
      {message && <p role="status" className="text-sm text-success">{message}</p>}
      {error ? <pre className="max-h-72 overflow-auto border border-danger/50 bg-danger/10 p-3 text-xs whitespace-pre-wrap text-danger">{error}</pre> : null}
      {refused && <Button variant="ghost" size="sm" className="justify-self-start text-danger" onClick={() => void act("force-merge")}>Merge anyway as the owner</Button>}
    </div>
  )
}

export function Agents({ repo, jobs, reload, item }: RepoProps) {
  const [prompt, setPrompt] = useState("")
  const [model, setModel] = useState("")
  const [error, setError] = useState<string | null>(null)
  const settings = usePoll(() => api<AppSettings>("/api/settings"), 0, "settings")
  const git = usePoll(() => api<GitInfo>(`/api/repos/${repo.id}/git`), 5000, `git-${repo.id}`)
  const tasks = jobs.filter((j) => (j.kind === "agent" || j.kind === "rule") && !j.team)
  const selected = tasks.find((j) => j.id === item) ?? null
  const start = async () => {
    setError(null)
    try {
      const res = await post<{ job: string }>(`/api/repos/${repo.id}/jobs`, { kind: "agent", prompt, model })
      setPrompt("")
      reload()
      location.hash = href.repo(repo.id, "agents", res.job)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const running = tasks.filter((t) => t.status === "running").length

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div className="grid content-start gap-6">
        <Card title="New task">
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void start() }}>
            <Textarea label="What should the agent do?" rows={6} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Fix the empty state on /lists when the user has no lists, with a phone layout too." />
            <ModelPicker label="Model" value={model} onChange={setModel} />
            <p className="text-xs text-muted">{settings.data?.isolation === "inplace" ? `Runs in ${repo.root}.` : "Runs in its own worktree and branch, so several tasks can run at once; you merge what you like."} {modeText[settings.data?.permissionMode ?? "acceptEdits"]} With Claude Code, the forge stop hook keeps it working until checks pass and the pages it touched are verified; with any runtime, forge checks again before it merges.</p>
            <p className="text-xs text-muted">Budget: up to <span className="text-ink">${Math.min(repo.spend.taskLimit, Math.max(0, repo.spend.dailyLimit - repo.spend.today)).toFixed(2)}</span> for this task · <span className="text-ink">${Math.max(0, repo.spend.dailyLimit - repo.spend.today).toFixed(2)}</span> of ${repo.spend.dailyLimit} left today. Agents cannot push.</p>
            <Button type="submit" lit={Boolean(prompt.trim())} disabled={!prompt.trim() || repo.spend.today >= repo.spend.dailyLimit}>Start agent</Button>
            <ErrorNote error={error} />
          </form>
        </Card>
        <section className="grid gap-2">
          <h2 className="flex items-center justify-between text-xs font-bold uppercase">Tasks {running > 0 && <span className="font-normal text-flame">{running} running</span>}</h2>
          {tasks.length === 0 ? (
            <Empty>No agent tasks yet.</Empty>
          ) : (
            <ul className="grid gap-px border border-line bg-line">
              {tasks.map((t) => (
                <li key={t.id}>
                  <a href={href.repo(repo.id, "agents", t.id)} aria-current={t.id === item ? "true" : undefined} className={cn("grid gap-1 px-3 py-2.5 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame", t.id === item ? "bg-surface-2" : "bg-surface hover:bg-surface-2")}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm">{t.title}</span>
                      <JobBadge job={t} />
                    </span>
                    <span className="truncate text-xs text-muted">{t.kind === "rule" ? "rule forge · " : ""}{t.model ? `${t.model.replace(/^(opencode|claude):/, "") || "default"} · ` : ""}{ago(t.started)}{t.costUsd ? ` · $${t.costUsd.toFixed(2)}` : ""}{t.parent ? " · follow-up" : ""}{t.branch ? ` · ${t.branch}` : ""}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <div className="grid content-start gap-6">
        {selected ? (
          <Card title={selected.kind === "rule" ? "Rule forge" : "Agent"} action={<span className="text-xs text-muted">{ago(selected.started)}</span>}>
            {selected.prompt && <p className="border-l-2 border-line-strong pl-3 text-sm whitespace-pre-wrap text-muted">{selected.prompt}</p>}
            {selected.status === "running" || !selected.result ? (
              <JobLog id={selected.id} height="h-[420px]" onDone={() => { reload(); void git.reload() }} />
            ) : (
              <>
                <div className="grid gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <JobBadge job={selected} />
                    {selected.costUsd !== null && <span className="text-xs text-muted">${selected.costUsd.toFixed(2)}</span>}
                    {selected.ended && <span className="text-xs text-muted">took {Math.max(1, Math.round((selected.ended - selected.started) / 60))} min</span>}
                  </div>
                  <div className="border border-line bg-bg p-4"><Markdown text={selected.result} /></div>
                </div>
                <details className="group border border-line">
                  <summary className="flex h-9 cursor-pointer items-center px-3 text-[11px] text-muted uppercase select-none hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">Full log</summary>
                  <div className="border-t border-line p-3"><JobLog id={selected.id} height="h-[360px]" /></div>
                </details>
              </>
            )}
            <Changes job={selected} />
            <Review repoId={repo.id} job={selected} reload={reload} />
          </Card>
        ) : (
          <Empty>Select a task to watch it live and review it.</Empty>
        )}
        <Card title="Repository state">
          {git.data?.uncommitted ? <pre className="overflow-auto border border-line bg-bg p-3 text-xs">{git.data.uncommitted}</pre> : <p className="text-sm text-muted">No uncommitted changes.</p>}
          <ul className="grid gap-1">
            {(git.data?.commits ?? []).slice(0, 8).map((c) => (
              <li key={c.sha} className="flex gap-3 text-xs">
                <span className="text-flame">{c.sha}</span>
                <span className="min-w-0 flex-1 truncate">{c.subject}</span>
                <span className="shrink-0 text-muted">{c.when}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}
