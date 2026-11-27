import { Badge, Button, cn } from "../pyre"
import { post, type Job, type Repo } from "../api"
import { href } from "../hooks/useRoute"
import { useState } from "react"
import { Empty, ErrorNote, PageTitle, ago } from "../ui/bits"

export type InboxItem = { key: string; repo: Repo; kind: "review" | "failed" | "verify" | "automation" | "team"; title: string; detail: string; link: string; job?: Job; at: number }
type ScheduleLite = { id: string; repo: string; name: string; lastNote: string | null; lastRun: number | null; enabled: boolean }

export function inboxItems(repos: Repo[], jobs: Job[], schedules: ScheduleLite[] = []): InboxItem[] {
  const byRoot = new Map(repos.map((r) => [r.root, r]))
  const items: InboxItem[] = []
  for (const j of jobs) {
    const repo = byRoot.get(j.repo)
    if (!repo || j.status === "running" || j.review || j.team) continue
    if (j.kind === "agent" || j.kind === "rule") {
      items.push({ key: j.id, repo, kind: j.status === "ok" ? "review" : "failed", title: j.title, detail: j.status === "ok" ? "Finished. Review the work." : `The agent ${j.status === "cancelled" ? "was stopped" : "failed"}. Look at the log.`, link: href.repo(repo.id, "runs", j.id), job: j, at: j.ended ?? j.started })
    }
  }
  for (const r of repos) {
    const last = r.stats?.lastRun
    if (last && !last.ok && last.kind === "verify") {
      items.push({ key: `verify-${r.root}-${last.id}`, repo: r, kind: "verify", title: `Verification failing in ${r.name}`, detail: (last.failedFeatures ?? []).slice(0, 4).join(", ") || "Open the run for details.", link: href.repo(r.id, "runs", last.id), at: Date.parse(last.at) / 1000 })
    }
  }
  for (const r of repos) {
    const t = r.team
    if (!t) continue
    const parts = [t.decisions && `${t.decisions} decision${t.decisions > 1 ? "s" : ""} to make`, t.blocked && `${t.blocked} task${t.blocked > 1 ? "s" : ""} stuck`, t.review && `${t.review} to review`, t.keys && `${t.keys} key${t.keys > 1 ? "s" : ""} to enter`, !t.running && t.pausedReason && `paused: ${t.pausedReason}`].filter(Boolean)
    if (parts.length) items.push({ key: `team-${r.root}`, repo: r, kind: "team", title: `${r.name} team needs you`, detail: parts.join(", "), link: href.repo(r.id, "team"), at: Date.now() / 1000 })
  }
  for (const sch of schedules) {
    const repo = byRoot.get(sch.repo)
    if (repo && sch.enabled && sch.lastNote?.startsWith("failed:")) {
      items.push({ key: `sched-${sch.id}-${sch.lastRun}`, repo, kind: "automation", title: `Automation failed: ${sch.name}`, detail: sch.lastNote.slice(8, 160), link: href.repo(repo.id, "automations"), at: sch.lastRun ?? 0 })
    }
  }
  return items.sort((a, b) => b.at - a.at)
}

const tone = { review: "fire", failed: "danger", verify: "danger", automation: "danger", team: "fire" } as const
const label = { review: "review", failed: "failed", verify: "failing", automation: "automation", team: "team" } as const

export function Inbox({ repos, jobs, schedules, reload }: { repos: Repo[]; jobs: Job[]; schedules: ScheduleLite[]; reload: () => void }) {
  const items = inboxItems(repos, jobs, schedules)
  const [error, setError] = useState<string | null>(null)
  const act = async (job: Job, action: string) => {
    setError(null)
    try {
      await post(`/api/jobs/${encodeURIComponent(job.id)}/review`, { action })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    reload()
  }
  return (
    <div className="grid max-w-4xl gap-6">
      <PageTitle eyebrow="Only what needs you" title="Inbox" />
      <ErrorNote error={error} />
      {items.length === 0 ? (
        <Empty>Nothing needs you right now.</Empty>
      ) : (
        <ul className="grid gap-px border border-line bg-line">
          {items.map((it) => (
            <li key={it.key} className="grid gap-3 bg-surface p-4 sm:grid-cols-[1fr_auto] sm:items-center">
              <a href={it.link} className={cn("grid min-w-0 gap-1 focus-visible:outline-2 focus-visible:outline-flame")}>
                <span className="flex items-center gap-2">
                  <Badge tone={tone[it.kind]}>{label[it.kind]}</Badge>
                  <span className="truncate text-sm">{it.title}</span>
                </span>
                <span className="truncate text-xs text-muted">{it.repo.name} · {it.detail} · {ago(it.at)}</span>
              </a>
              <div className="flex gap-2">
                <a href={it.link} className="inline-flex h-8 items-center border border-line bg-surface px-3 font-display text-[11px] uppercase transition-colors hover:border-flame hover:text-flame focus-visible:outline-2 focus-visible:outline-flame">Open</a>
                {it.job && it.kind === "review" && <Button size="sm" variant="secondary" onClick={() => void act(it.job!, "approve")}>{it.job.worktree ? "Merge" : "Approve"}</Button>}
                {it.job && !it.job.worktree && <Button size="sm" variant="ghost" onClick={() => void act(it.job!, "dismiss")}>Dismiss</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
