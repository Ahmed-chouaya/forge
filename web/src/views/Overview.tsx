import { useState } from "react"
import { Badge, Button, Card, Dialog, FireProgress, Select, cn } from "../pyre"
import { api, evidenceUrl, post, type Run } from "../api"
import { usePoll } from "../hooks/usePoll"
import { ErrorNote, Empty, JobLog, RunBadge, Stat, ago, pct, rowButton, seconds, td, th } from "../ui/bits"
import type { RepoProps } from "./RepoView"

function summary(r: Run) {
  if (r.kind === "verify") return `${r.passed ?? 0} passed${r.flaky ? ` (${r.flaky} flaky)` : ""}, ${r.failed ?? 0} failed${r.failedFeatures?.length ? `: ${r.failedFeatures.slice(0, 3).join(", ")}${r.failedFeatures.length > 3 ? "…" : ""}` : ""}`
  const parts: string[] = []
  if (r.typecheck && !r.typecheck.ok) parts.push(`${r.typecheck.errors} type error(s)`)
  parts.push(r.lint?.newCount ? `${r.lint.newCount} new lint violation(s)` : "no new lint violations")
  return parts.join(", ")
}

function Viewer({ src, kind, onClose }: { src: string | null; kind: "img" | "video"; onClose: () => void }) {
  return (
    <Dialog open={Boolean(src)} onClose={onClose} title={kind === "img" ? "Screenshot" : "Video"} wide>
      {src && (kind === "img" ? <img src={src} alt="Full screenshot" className="w-full border border-line" /> : <video src={src} controls autoPlay className="w-full border border-line" />)}
    </Dialog>
  )
}

export function RunDetail({ repoId, runId, onClose }: { repoId: number; runId: string | null; onClose: () => void }) {
  const run = usePoll(() => (runId ? api<Run>(`/api/repos/${repoId}/runs/${encodeURIComponent(runId)}`) : Promise.resolve(null)), 0, runId ?? "none")
  const [view, setView] = useState<{ src: string; kind: "img" | "video" } | null>(null)
  const r = run.data
  return (
    <Dialog open={Boolean(runId)} onClose={onClose} title={r ? `${r.kind} · ${ago(r.at)} · ${r.branch} ${r.sha}` : "Run"} wide>
      <ErrorNote error={run.error} />
      {r?.kind === "check" && (
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <RunBadge ok={r.ok} />
            {(r.checks ?? []).map((c) => <Badge key={c.name} tone={c.ok ? "success" : "danger"} title={c.error}>{c.name}{c.format !== "exit" ? ` · ${c.problems}` : ""}</Badge>)}
            {!r.checks && <Badge tone={r.typecheck?.ok ? "success" : "danger"}>typecheck {r.typecheck?.ok ? "ok" : `${r.typecheck?.errors} errors`}</Badge>}
            <Badge tone={r.lint?.newCount ? "danger" : "success"}>{r.lint?.newCount ?? 0} new problems</Badge>
            <Badge>debt {r.lint?.debt}</Badge>
          </div>
          {r.typecheck?.output && <pre className="max-h-80 overflow-auto border border-line bg-bg p-3 text-xs whitespace-pre-wrap">{r.typecheck.output}</pre>}
          {(r.newViolations ?? []).length > 0 ? (
            <ul className="grid gap-px border border-line">
              {r.newViolations!.map((v, i) => (
                <li key={i} className="grid gap-1 bg-surface px-3 py-2">
                  <span className="text-sm"><span className="text-flame">{v.file}:{v.line}</span> <span className="text-muted">{v.rule}</span></span>
                  <span className="text-xs text-muted">{v.message}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No new violations.</p>
          )}
        </div>
      )}
      {r?.kind === "verify" && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
          {(r.results ?? []).map((f) => {
            const dir = `${f.id}--${f.viewport}`
            const files = f.evidence ?? ["screenshot.png", ...(f.video ? ["video.webm"] : [])]
            const image = f.screenshot === undefined ? "screenshot.png" : f.screenshot
            const shot = image ? evidenceUrl(repoId, r.id, dir, image) : null
            const others = files.filter((x) => x !== image && x !== f.video)
            const issues = [...f.problems, ...f.pageErrors.slice(0, 2), ...f.consoleErrors.slice(0, 3), ...f.failedRequests.slice(0, 3)]
            return (
              <article key={dir} className={cn("grid content-start border bg-surface", f.ok ? "border-line" : "border-danger/60")}>
                {shot ? (
                  <button type="button" onClick={() => setView({ src: shot, kind: "img" })} className="block border-b border-line bg-bg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">
                    <img src={shot} alt={`Screenshot of ${f.id} (${f.viewport})`} loading="lazy" className="h-40 w-full object-cover object-top" />
                  </button>
                ) : (
                  <div className="grid h-40 place-items-center border-b border-line bg-bg text-xs text-muted">{f.verifier ?? f.viewport}: no image</div>
                )}
                <div className="grid gap-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold">{f.id} <span className="font-normal text-muted">{f.viewport}</span></span>
                    <span className="flex gap-1">{f.flaky && <Badge>flaky</Badge>}<RunBadge ok={f.ok} /></span>
                  </div>
                  <span className="truncate text-xs text-muted">{new URL(f.finalUrl || "http://x/").pathname} · {seconds(f.ms)}</span>
                  {f.video && <Button size="sm" variant="ghost" onClick={() => setView({ src: evidenceUrl(repoId, r.id, dir, f.video!), kind: "video" })}>Watch video</Button>}
                  {others.length > 0 && (
                    <ul className="flex flex-wrap gap-2 text-xs">
                      {others.map((x) => <li key={x}><a className="text-flame underline-offset-4 hover:underline" href={evidenceUrl(repoId, r.id, dir, x)} target="_blank" rel="noreferrer">{x}</a></li>)}
                    </ul>
                  )}
                  {issues.length > 0 && <ul className="grid gap-1 text-xs break-words text-danger">{issues.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                  {(f.warnings ?? []).length > 0 && <ul className="grid gap-1 text-xs break-words text-muted">{f.warnings!.slice(0, 3).map((x, i) => <li key={i}>{x}</li>)}</ul>}
                </div>
              </article>
            )
          })}
        </div>
      )}
      <Viewer src={view?.src ?? null} kind={view?.kind ?? "img"} onClose={() => setView(null)} />
    </Dialog>
  )
}

export function Overview({ repo, jobs, reload }: RepoProps) {
  const runs = usePoll(() => api<Run[]>(`/api/repos/${repo.id}/runs?limit=100`), 5000, `runs-${repo.id}`)
  const [scope, setScope] = useState("changed")
  const [error, setError] = useState<string | null>(null)
  const [openRun, setOpenRun] = useState<string | null>(null)
  const [branchFilter, setBranchFilter] = useState("all")
  const active = jobs.find((j) => j.status === "running" && ["check", "verify", "discover", "init"].includes(j.kind))
  const [shownJob, setShownJob] = useState<string | null>(null)
  const jobId = active?.id ?? shownJob
  const s = repo.stats
  const start = async (kind: string, body: Record<string, unknown> = {}) => {
    setError(null)
    try {
      const res = await post<{ job: string }>(`/api/repos/${repo.id}/jobs`, { kind, ...body })
      setShownJob(res.job)
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const verifying = jobs.some((j) => j.status === "running" && j.kind === "verify")

  if (!s?.initialized) {
    const init = jobs.find((j) => j.kind === "init")
    return (
      <div className="grid max-w-3xl gap-4">
        <Card title="Set up forge">
          <p className="text-sm text-muted">This repository has no forge.json yet. Setting up adds the config, the lint rules and baseline, the feature map, the agent skill and the stop hook.</p>
          <ErrorNote error={error} />
          <Button lit={!init || init.status !== "running"} disabled={init?.status === "running"} onClick={() => void start("init")}>Set up forge</Button>
        </Card>
        {(init || shownJob) && <JobLog id={(init?.id ?? shownJob)!} onDone={() => reload()} />}
      </div>
    )
  }

  const debtPaid = s.debt && s.debt.initial > 0 ? (s.debt.initial - s.debt.now) / s.debt.initial : 0
  const updating = jobs.some((j) => j.status === "running" && j.kind === "init")
  return (
    <div className="grid gap-6">
      {s.outdated && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 border border-spark/50 bg-spark/10 px-4 py-3">
          <span className="text-sm">This repository's forge rules or agent skill are older than this forge version. Update keeps settings, features, local rules and debt.</span>
          <Button size="sm" variant="secondary" disabled={updating} onClick={() => void start("init")}>{updating ? "Updating…" : "Update setup"}</Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label={`Checks on ${s.branch ?? "branch"} · 7 d`} value={pct(s.check.rate)} sub={`${s.check.passed} of ${s.check.runs} runs`} tone={s.check.rate === null ? undefined : s.check.rate >= 0.8 ? "good" : "bad"} />
        <Stat label={`Verify on ${s.branch ?? "branch"} · 7 d`} value={pct(s.verify.rate)} sub={`${s.verify.passed} of ${s.verify.runs} runs`} tone={s.verify.rate === null ? undefined : s.verify.rate >= 0.8 ? "good" : "bad"} />
        <Stat label="Revert rate · 30 d" value={pct(s.reverts30d.rate)} sub={`${s.reverts30d.reverts} of ${s.reverts30d.commits} commits`} />
        <Stat label="Lint debt" value={s.debt?.now ?? "–"} sub={s.debt ? `from ${s.debt.initial} at start` : "no baseline"} />
        <Stat label="Agent spend today" value={`$${repo.spend.today.toFixed(2)}`} sub={`of $${repo.spend.dailyLimit} · 7 d $${repo.spend.week.toFixed(2)}`} tone={repo.spend.today >= repo.spend.dailyLimit ? "bad" : undefined} />
      </div>
      {s.debt && <FireProgress value={debtPaid} label="Debt paid down" />}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card title="Run">
          <Select label="Verify" value={scope} onChange={(e) => setScope(e.target.value)} options={[{ value: "changed", label: "Pages your changes touch" }, { value: "all", label: "Every feature" }]} />
          <Button lit={!verifying} disabled={verifying} onClick={() => void start("verify", { changed: scope === "changed" })}>{verifying ? "Verifying…" : "Verify"}</Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => void start("check")}>Check</Button>
            <Button variant="ghost" onClick={() => void start("discover")}>Find new pages</Button>
          </div>
          <ErrorNote error={error} />
        </Card>
        <Card title="Live output">
          {jobId ? <JobLog id={jobId} onDone={() => { void runs.reload(); reload() }} /> : <Empty>Start a run to see its output here.</Empty>}
        </Card>
      </div>

      <section className="grid gap-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xs font-bold uppercase">Runs</h2>
          <Select aria-label="Which runs" className="w-64" value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} options={[{ value: "all", label: "All branches" }, { value: "main", label: `Only ${s.branch ?? "this branch"}` }, { value: "agents", label: "Only agent tasks" }]} />
        </div>
        <ErrorNote error={runs.error} />
        {runs.data && runs.data.length === 0 && <Empty>No runs yet. Agents record them with forge check and forge verify.</Empty>}
        {runs.data && runs.data.length > 0 && (() => {
          const shown = runs.data.filter((r) => branchFilter === "all" || (branchFilter === "main" ? r.branch === s.branch : r.branch.startsWith("forge/")))
          return shown.length === 0 ? <Empty>No runs for this filter.</Empty> : (
          <div className="relative min-w-0 overflow-x-auto border border-line bg-surface">
            <table className="w-full min-w-[560px] border-collapse">
              <thead><tr><th className={th}>Result</th><th className={th}>Kind</th><th className={th}>Summary</th><th className={cn(th, "max-md:hidden")}>Branch</th><th className={th}>When</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} tabIndex={0} className={rowButton} onClick={() => setOpenRun(r.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenRun(r.id) } }}>
                    <td className={td}><RunBadge ok={r.ok} /></td>
                    <td className={td}>{r.kind}</td>
                    <td className={cn(td, "max-w-[420px] truncate")}>{summary(r)}</td>
                    <td className={cn(td, "text-muted max-md:hidden")}>{r.branch} · {r.sha}</td>
                    <td className={cn(td, "whitespace-nowrap text-muted")}>{ago(r.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )
        })()}
      </section>
      <RunDetail repoId={repo.id} runId={openRun} onClose={() => setOpenRun(null)} />
    </div>
  )
}
