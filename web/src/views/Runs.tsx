import { useMedia } from "../hooks/useMedia"
import { useRef, useState } from "react"
import { Badge, Banner, Bracket, Button, Card, Collapsible, Composer, Dialog, EmptyState, ErrorNote, EvidenceCard, EvidenceViewer, Glyph, List, ListRow, Menu, SplitView, Table, Tabs, Td, Textarea, Tr, type EvidenceView, type GlyphState } from "../pyre"
import { api, evidenceUrl, post, type AppSettings, type GitInfo, type Job, type JobDiff, type Run } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { JobBadge, JobLog } from "../ui/JobLog"
import { ago, pct, seconds } from "../ui/format"
import { Markdown } from "../ui/Markdown"
import { ModelPicker } from "../ui/ModelPicker"
import type { RepoProps } from "./RepoView"

const PAGE = 50

const modeText: Record<string, string> = {
  default: "Agents ask before every tool use, so headless runs stop at the first edit.",
  acceptEdits: "Agents edit files and run forge, npm, npx, node and git without asking.",
  bypassPermissions: "Agents run any command without asking.",
}

export const isAgentTask = (j: Job) => (j.kind === "agent" || j.kind === "rule") && !j.team

function summary(r: Run) {
  if (r.kind === "verify") return `${r.passed ?? 0} passed${r.flaky ? ` (${r.flaky} flaky)` : ""}, ${r.failed ?? 0} failed${r.failedFeatures?.length ? `: ${r.failedFeatures.slice(0, 3).join(", ")}${r.failedFeatures.length > 3 ? "…" : ""}` : ""}`
  const parts: string[] = []
  if (r.typecheck && !r.typecheck.ok) parts.push(`${r.typecheck.errors} type error(s)`)
  parts.push(r.lint?.newCount ? `${r.lint.newCount} new lint violation(s)` : "no new lint violations")
  return parts.join(", ")
}

function jobGlyph(j: Job): GlyphState {
  if (j.status === "running") return "building"
  if (j.review?.startsWith("merged") || j.review === "approved") return "done"
  if (j.review === "discarded" || j.review === "dismissed" || j.status === "cancelled") return "idle"
  if (j.status === "ok") return "waiting"
  return "stuck"
}

function RunEvidence(props: React.ComponentProps<typeof EvidenceCard>) {
  const shot = useMedia(props.shotUrl)
  return <EvidenceCard {...props} shotUrl={shot} />
}

function RunViewer({ view, onClose }: React.ComponentProps<typeof EvidenceViewer>) {
  const video = useMedia(view?.kind === "video" ? view.url : null)
  return <EvidenceViewer view={view?.kind === "video" ? video ? { ...view, url: video } : null : view} onClose={onClose} />
}

function RunPanel({ repoId, runId, onClose }: { repoId: number; runId: string; onClose: () => void }) {
  const run = usePoll(() => api<Run>(`/api/repos/${repoId}/runs/${encodeURIComponent(runId)}`), 0, runId)
  const [view, setView] = useState<EvidenceView | null>(null)
  const r = run.data
  const cards = (r?.results ?? []).map((f) => {
    const dir = `${f.id}--${f.viewport}`
    const files = f.evidence ?? ["screenshot.png", ...(f.video ? ["video.webm"] : [])]
    const image = f.screenshot === undefined ? "screenshot.png" : f.screenshot
    return {
      f,
      el: (
        <RunEvidence
          key={dir}
          title={f.id}
          viewport={f.viewport}
          ok={f.ok}
          flaky={f.flaky}
          path={new URL(f.finalUrl || "http://x/").pathname}
          at={seconds(f.ms)}
          shotUrl={image ? evidenceUrl(repoId, r!.id, dir, image) : null}
          videoUrl={f.video ? evidenceUrl(repoId, r!.id, dir, f.video) : null}
          links={files.filter((x) => x !== image && x !== f.video).map((x) => ({ label: x, url: evidenceUrl(repoId, r!.id, dir, x) }))}
          problems={[...f.problems, ...f.pageErrors.slice(0, 2), ...f.consoleErrors.slice(0, 3), ...f.failedRequests.slice(0, 3)]}
          warnings={f.warnings ?? []}
          emptyLabel={f.verifier ?? f.viewport}
          onOpen={setView}
        />
      ),
    }
  })
  const failed = cards.filter((c) => !c.f.ok)
  const passed = cards.filter((c) => c.f.ok)
  return (
    <div className="grid gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-1">
          {r && <span><Badge tone={r.ok ? "success" : "danger"}>{r.ok ? "pass" : "fail"}</Badge></span>}
          <h2 className="text-title font-bold">{r ? `${r.kind === "verify" ? "Verify" : "Checks"} on ${r.branch}, ${ago(r.at)}` : "Loading…"}</h2>
          {r && <span className="text-muted">{r.kind === "verify" ? summary(r) : `Commit ${r.sha}`}</span>}
        </div>
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      <ErrorNote error={run.error} />
      {r?.kind === "check" && (
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            {(r.checks ?? []).map((c) => <Badge key={c.name} tone={c.ok ? "success" : "danger"} title={c.error}>{c.name}{c.format !== "exit" ? ` ${c.problems}` : ""}</Badge>)}
            {!r.checks && <Badge tone={r.typecheck?.ok ? "success" : "danger"}>typecheck {r.typecheck?.ok ? "ok" : `${r.typecheck?.errors} errors`}</Badge>}
            <Badge tone={r.lint?.newCount ? "danger" : "success"}>{r.lint?.newCount ?? 0} new problems</Badge>
            <Badge>debt {r.lint?.debt}</Badge>
          </div>
          {r.typecheck?.output && <pre className="rounded-lg border border-line bg-bg p-3 text-label whitespace-pre-wrap [overflow-wrap:anywhere]">{r.typecheck.output}</pre>}
          {(r.newViolations ?? []).length > 0 ? (
            <List label="New violations">
              {r.newViolations!.map((v, i) => <ListRow key={i} glyph="stuck" title={`${v.file}:${v.line}`} meta={`${v.rule}: ${v.message}`} />)}
            </List>
          ) : <p className="text-muted">No new violations.</p>}
        </div>
      )}
      {r?.kind === "verify" && (
        <>
          {failed.length > 0 && <div className="grid gap-3"><span className="text-label text-muted">Failed</span>{failed.map((c) => c.el)}</div>}
          {passed.length > 0 && <Collapsible summary="Passed" count={passed.length} defaultOpen={failed.length === 0}><div className="grid gap-3">{passed.map((c) => c.el)}</div></Collapsible>}
        </>
      )}
      <RunViewer view={view} onClose={() => setView(null)} />
    </div>
  )
}

function Changes({ job }: { job: Job }) {
  const diff = usePoll(() => api<JobDiff>(`/api/jobs/${encodeURIComponent(job.id)}/diff`), job.status === "running" ? 5000 : 0, `diff-${job.id}-${job.status}-${job.review}`)
  const d = diff.data
  if (!job.worktree) return null
  if (d && !d.exists) return <p className="text-muted">Branch <span className="text-ink">{job.branch}</span> was {job.review === "merged" ? `merged into ${job.baseBranch}` : "removed"}.</p>
  return (
    <div className="grid gap-2">
      <span className="text-label text-muted">Changes on {job.branch}, from {job.baseBranch}</span>
      {d?.committed ? <pre className="overflow-auto rounded-lg border border-line bg-bg p-3 text-label">{d.committed}</pre> : <p className="text-muted">No commits yet.</p>}
      {(d?.commits ?? []).length > 0 && (
        <ul className="grid gap-1">
          {d!.commits!.map((c) => <li key={c.sha} className="flex gap-3 text-label"><span className="text-flame">{c.sha}</span><span className="min-w-0 flex-1 truncate">{c.subject}</span><span className="shrink-0 text-muted">{c.when}</span></li>)}
        </ul>
      )}
      {(d?.uncommitted || (d?.untracked ?? 0) > 0) && <p className="text-label text-danger">Uncommitted work in the worktree{d?.untracked ? ` (${d.untracked} new files)` : ""}: it will not be merged until the agent commits it.</p>}
    </div>
  )
}

function Review({ repoId, job, reload, shipLevel }: { repoId: number; job: Job; reload: () => void; shipLevel?: string }) {
  const [note, setNote] = useState("")
  const [model, setModel] = useState(job.model ?? "")
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [refused, setRefused] = useState(false)
  const isolated = Boolean(job.worktree)
  const review = job.review ?? ""
  const onGithub = /^pr #\d+ closed$/.test(review) ? "Pull request closed on GitHub" : /^pr #\d+$/.test(review) ? "Pull request open on GitHub" : review.startsWith("landed") ? "Landed on GitHub" : null
  const done = Boolean(job.review?.startsWith("merged")) || job.review === "discarded" || job.review === "approved" || Boolean(onGithub)
  const ships = shipLevel !== undefined && shipLevel !== "local"
  const handedOff = /^pr #\d+ waits for you$/.test(review)
  const shown = usePoll(() => (ships && isolated && !done ? api<JobDiff>(`/api/jobs/${encodeURIComponent(job.id)}/diff`) : Promise.resolve(null)), 5000, `shown-${job.id}-${ships}`)
  const sha = shown.data?.head ?? null
  const act = async (action: string) => {
    setError(null)
    setMessage(null)
    try {
      const res = await post<{ job?: string; message?: string }>(`/api/jobs/${encodeURIComponent(job.id)}/review`, { action, note, model: action === "sendback" ? model : "", sha: action === "approve" && ships ? sha : undefined })
      setNote("")
      setConfirmDiscard(false)
      if (res.message) setMessage(res.message)
      reload()
      if (res.job) location.hash = href.repo(repoId, "runs", res.job)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg)
      setRefused(action === "approve" && msg.includes("will not merge it"))
    }
  }
  if (job.status === "running") return null
  return (
    <div className="grid gap-3 border-t border-line pt-4">
      <span className="text-label text-muted">Your review</span>
      {onGithub && <p role="status" className="text-muted">{onGithub}</p>}
      {handedOff && <p role="status" className="text-muted">Handed to you: press Ship it, or merge or close the pull request on GitHub</p>}
      <Textarea label="Note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should change? Send back continues this agent's session; Make a rule turns the note into a lint rule for every future agent." />
      {!done && !handedOff && job.sessionId && <ModelPicker label="Send back on" value={model} onChange={setModel} hint="Another model or runtime picks up the same worktree with a handoff of what this agent did." />}
      <div className="flex flex-wrap gap-2">
        {!done && <Button size="sm" disabled={ships && isolated && !sha} onClick={() => void act("approve")}>{ships && isolated ? "Ship it" : isolated ? `Merge into ${job.baseBranch ?? "base"}` : "Approve"}</Button>}
        {!done && !handedOff && <Button variant="secondary" size="sm" disabled={!note.trim() || !job.sessionId} onClick={() => void act("sendback")}>Send back</Button>}
        <Button variant="ghost" size="sm" disabled={!note.trim()} onClick={() => void act("rule")}>Make a rule</Button>
        {!done && !handedOff && !confirmDiscard && <Button variant="ghost" size="sm" onClick={() => (isolated ? setConfirmDiscard(true) : void act("dismiss"))}>{isolated ? "Discard" : "Dismiss"}</Button>}
        {confirmDiscard && (
          <>
            <Button variant="ghost" size="sm" className="text-danger" onClick={() => void act("dismiss")}>Throw away {job.branch}</Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(false)}>Keep it</Button>
          </>
        )}
      </div>
      {message && <p role="status" className="text-success">{message}</p>}
      {error && <pre className="rounded-lg border border-danger/50 bg-danger/10 p-3 text-label whitespace-pre-wrap text-danger [overflow-wrap:anywhere]">{error}</pre>}
      {refused && !ships && <Button variant="ghost" size="sm" className="justify-self-start text-danger" onClick={() => void act("force-merge")}>Merge anyway as the owner</Button>}
    </div>
  )
}

function AgentPanel({ repoId, job, reload, onClose, shipLevel }: { repoId: number; job: Job; reload: () => void; onClose: () => void; shipLevel?: string }) {
  return (
    <div className="grid gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-1">
          <span className="flex items-center gap-2"><JobBadge job={job} />{job.costUsd !== null && <span className="text-label text-muted">${job.costUsd.toFixed(2)}</span>}{job.ended && <span className="text-label text-muted">took {Math.max(1, Math.round((job.ended - job.started) / 60))} min</span>}</span>
          <h2 className="text-title font-bold [overflow-wrap:anywhere]">{job.title}</h2>
          <span className="text-label text-muted">{job.kind === "rule" ? "Rule forge, " : ""}started {ago(job.started)}</span>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      {job.prompt && <p className="border-l border-line-strong pl-3 whitespace-pre-wrap text-muted">{job.prompt}</p>}
      {job.status === "running" || !job.result ? (
        <JobLog id={job.id} height="h-[420px]" onDone={reload} />
      ) : (
        <>
          <div className="rounded-lg border border-line bg-bg p-4"><Markdown text={job.result} /></div>
          <Collapsible summary="Full log"><JobLog id={job.id} height="h-[360px]" /></Collapsible>
        </>
      )}
      <Changes job={job} />
      <Review repoId={repoId} job={job} reload={reload} shipLevel={shipLevel} />
    </div>
  )
}

function NewAgentTask({ repo, open, onClose, reload }: { repo: RepoProps["repo"]; open: boolean; onClose: () => void; reload: () => void }) {
  const [prompt, setPrompt] = useState("")
  const [model, setModel] = useState("")
  const [error, setError] = useState<string | null>(null)
  const settings = usePoll(() => api<AppSettings>("/api/settings"), 0, "settings")
  const left = Math.max(0, repo.spend.dailyLimit - repo.spend.today)
  const ready = Boolean(prompt.trim()) && repo.spend.today < repo.spend.dailyLimit
  const start = async () => {
    if (!ready) return
    setError(null)
    try {
      const res = await post<{ job: string }>(`/api/repos/${repo.id}/jobs`, { kind: "agent", prompt, model })
      setPrompt("")
      onClose()
      reload()
      location.hash = href.repo(repo.id, "runs", res.job)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="New agent task" wide>
      <div className="grid gap-4">
        <Composer
          label="What should the agent do?"
          placeholder="Fix the empty state on /lists when the user has no lists, with a phone layout too."
          rows={4}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onSubmit={() => void start()}
          tools={<ModelPicker value={model} onChange={setModel} />}
          action={<Button size="sm" lit={ready} disabled={!ready} onClick={() => void start()}>Start agent</Button>}
        />
        <p className="text-label text-muted">Budget: up to <span className="text-ink">${Math.min(repo.spend.taskLimit, left).toFixed(2)}</span> for this task, <span className="text-ink">${left.toFixed(2)}</span> of ${repo.spend.dailyLimit} left today. Agents cannot push.</p>
        <p className="text-label text-muted">{settings.data?.isolation === "inplace" ? `Runs in ${repo.root}.` : "Runs in its own worktree and branch, so several tasks can run at once; you merge what you like."} {modeText[settings.data?.permissionMode ?? "acceptEdits"]} Forge checks again before it merges.</p>
        <ErrorNote error={error} />
      </div>
    </Dialog>
  )
}

function RepoState({ repoId }: { repoId: number }) {
  const git = usePoll(() => api<GitInfo>(`/api/repos/${repoId}/git`), 5000, `git-${repoId}`)
  return (
    <Card title="Repository state">
      {git.data?.uncommitted ? <pre className="overflow-auto rounded-lg border border-line bg-bg p-3 text-label">{git.data.uncommitted}</pre> : <p className="text-muted">No uncommitted changes.</p>}
      <ul className="grid gap-1">
        {(git.data?.commits ?? []).slice(0, 8).map((c) => <li key={c.sha} className="flex gap-3 text-label"><span className="text-flame">{c.sha}</span><span className="min-w-0 flex-1 truncate">{c.subject}</span><span className="shrink-0 text-muted">{c.when}</span></li>)}
      </ul>
    </Card>
  )
}

export function Runs({ repo, jobs, reload, item }: RepoProps) {
  const [limit, setLimit] = useState(PAGE)
  const runs = usePoll(() => api<Run[]>(`/api/repos/${repo.id}/runs?limit=${limit}`), 5000, `runs-${repo.id}-${limit}`)
  const tasks = jobs.filter(isAgentTask)
  const [filter, setFilter] = useState(() => (tasks.some((j) => j.id === item) ? "agent" : "all"))
  const [branch, setBranch] = useState("all")
  const [branchOpen, setBranchOpen] = useState(false)
  const branchButton = useRef<HTMLButtonElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [shownJob, setShownJob] = useState<string | null>(null)
  const [newTask, setNewTask] = useState(false)
  const s = repo.stats
  const active = jobs.find((j) => j.status === "running" && ["check", "verify", "discover", "init"].includes(j.kind))
  const liveJob = active?.id ?? shownJob
  const verifying = jobs.some((j) => j.status === "running" && j.kind === "verify")
  const start = async (kind: string, body: Record<string, unknown> = {}) => {
    setError(null)
    try {
      const res = await post<{ job: string }>(`/api/repos/${repo.id}/jobs`, { kind, ...body })
      setShownJob(res.job)
      location.hash = href.repo(repo.id, "runs")
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  if (!s?.initialized) {
    const init = jobs.find((j) => j.kind === "init")
    return (
      <div className="grid max-w-3xl gap-4">
        <Card title="Set up forge">
          <p className="text-muted">This repository has no forge.json yet. Setting up adds the config, the lint rules and baseline, the feature map, the agent skill and the stop hook.</p>
          <ErrorNote error={error} />
          <Button className="justify-self-start" lit={!init || init.status !== "running"} disabled={init?.status === "running"} onClick={() => void start("init")}>Set up forge</Button>
        </Card>
        {(init || shownJob) && <JobLog id={(init?.id ?? shownJob)!} onDone={() => reload()} />}
      </div>
    )
  }

  const close = () => { location.hash = href.repo(repo.id, "runs") }
  const selectedJob = jobs.find((j) => j.id === item && (j.kind === "agent" || j.kind === "rule"))
  const all = runs.data ?? []
  const shown = all.filter((r) => (filter === "all" || (filter === "checks" ? r.kind === "check" : r.kind === "verify")) && (branch === "all" || (branch === "main" ? r.branch === s.branch : r.branch.startsWith("forge/"))))
  const waitingReview = tasks.filter((t) => t.status !== "running" && !t.review).length
  const branchLabel = { all: "All branches", main: `Only ${s.branch ?? "this branch"}`, agents: "Only agent branches" }[branch]
  const detail = selectedJob ? (
    <AgentPanel repoId={repo.id} job={selectedJob} reload={reload} onClose={close} shipLevel={repo.ship?.level} />
  ) : item ? (
    <RunPanel key={item} repoId={repo.id} runId={item} onClose={close} />
  ) : liveJob ? (
    <div className="grid gap-3"><span className="text-label text-muted">Live output</span><JobLog id={liveJob} onDone={() => { void runs.reload(); reload() }} /></div>
  ) : undefined

  const list = filter === "agent" ? (
    <div className="grid gap-4">
      {tasks.length === 0 ? <EmptyState action={<Button variant="secondary" size="sm" onClick={() => setNewTask(true)}>New agent task</Button>}>No agent tasks yet.</EmptyState> : (
        <List label="Agent tasks">
          {tasks.map((t) => (
            <ListRow
              key={t.id}
              glyph={jobGlyph(t)}
              href={href.repo(repo.id, "runs", t.id)}
              title={t.title}
              meta={[t.kind === "rule" ? "rule forge" : null, t.model ? t.model.replace(/^(opencode|claude):/, "") || "default model" : null, ago(t.started), t.costUsd ? `$${t.costUsd.toFixed(2)}` : null, t.branch].filter(Boolean).join(", ")}
              actions={<JobBadge job={t} />}
            />
          ))}
        </List>
      )}
      <RepoState repoId={repo.id} />
    </div>
  ) : (
    <div className="grid gap-3">
      <ErrorNote error={runs.error} />
      {runs.data && shown.length === 0 ? <EmptyState>{all.length ? "No runs for this filter." : "No runs yet. Agents record them with forge check and forge verify."}</EmptyState> : (
        <Table label="Runs" columns={[{ label: "Result" }, { label: "Kind" }, { label: "Summary" }, { label: "Branch", className: "max-lg:hidden" }, { label: "When" }]}>
          {shown.map((r) => (
            <Tr key={r.id} onOpen={() => { location.hash = href.repo(repo.id, "runs", r.id) }}>
              <Td><Badge tone={r.ok ? "success" : "danger"}>{r.ok ? "pass" : "fail"}</Badge></Td>
              <Td>{r.kind}</Td>
              <Td><span className="block max-w-[420px] truncate max-md:max-w-[150px]">{summary(r)}</span></Td>
              <Td className="text-muted max-lg:hidden"><span className="block max-w-[220px] truncate">{r.branch}</span></Td>
              <Td className="whitespace-nowrap text-muted">{ago(r.at)}</Td>
            </Tr>
          ))}
        </Table>
      )}
      {all.length >= limit && (
        <div className="flex items-center gap-3">
          <span className="text-label text-muted">Showing the latest {limit} runs.</span>
          <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + PAGE)}>Load older</Button>
        </div>
      )}
    </div>
  )

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Bracket label="checks pass">{pct(s.check.rate)}</Bracket>
        <Bracket label="verify pass">{pct(s.verify.rate)}</Bracket>
        <Bracket label="reverts 30 days">{pct(s.reverts30d.rate)}</Bracket>
        <Bracket label="lint debt">{s.debt?.now ?? "–"}</Bracket>
        <Bracket label="spent today">${repo.spend.today.toFixed(2)} of ${repo.spend.dailyLimit}</Bracket>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button lit={!verifying} disabled={verifying} onClick={() => void start("verify", { changed: true })}>{verifying ? "Verifying…" : "Verify my changes"}</Button>
        <Button variant="secondary" onClick={() => void start("check")}>Run checks</Button>
        <Button variant="ghost" disabled={verifying} onClick={() => void start("verify", { changed: false })}>Verify everything</Button>
        <Button variant="ghost" onClick={() => void start("discover")}>Find new pages</Button>
        <Button variant="ghost" onClick={() => setNewTask(true)}>New agent task</Button>
      </div>
      <ErrorNote error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Tabs variant="segmented" label="Show" active={filter} onSelect={setFilter} items={[{ id: "all", label: "All runs" }, { id: "checks", label: "Checks" }, { id: "verify", label: "Verify" }, { id: "agent", label: "Agent tasks", count: waitingReview }]} />
        {filter !== "agent" && (
          <span className="relative">
            <Button ref={branchButton} size="sm" variant="ghost" aria-haspopup="listbox" aria-expanded={branchOpen} onClick={() => setBranchOpen((o) => !o)}>{branchLabel} ▾</Button>
            <Menu open={branchOpen} onClose={() => setBranchOpen(false)} anchorRef={branchButton} label="Branches" value={branch} onChange={setBranch} groups={[{ options: [{ value: "all", label: "All branches" }, { value: "main", label: `Only ${s.branch ?? "this branch"}` }, { value: "agents", label: "Only agent branches", note: "forge/…" }] }]} />
          </span>
        )}
        {active && <span className="flex items-center gap-2 text-label text-spark"><Glyph state="building" />{active.title} is running</span>}
      </div>
      <SplitView main={list} detail={detail} detailLabel={selectedJob ? "Agent task details" : item ? "Run details" : "Live output"} />
      <NewAgentTask repo={repo} open={newTask} onClose={() => setNewTask(false)} reload={reload} />
    </div>
  )
}

export function UpdateSetupBanner({ repo, jobs }: Pick<RepoProps, "repo" | "jobs">) {
  const [error, setError] = useState<string | null>(null)
  if (!repo.stats?.outdated) return null
  const updating = jobs.some((j) => j.status === "running" && j.kind === "init")
  const update = async () => {
    setError(null)
    try { await post(`/api/repos/${repo.id}/jobs`, { kind: "init" }) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <>
      <Banner tone="warning" action={<Button size="sm" variant="secondary" disabled={updating} onClick={() => void update()}>{updating ? "Updating…" : "Update setup"}</Button>}>
        This repository's forge rules or agent skill are older than this forge version. Update keeps settings, features, local rules and debt.
      </Banner>
      <ErrorNote error={error} />
    </>
  )
}
