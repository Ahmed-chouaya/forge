import { useState } from "react"
import { Button, EmptyState, ErrorNote, List, ListRow, PageHeader, type GlyphState } from "../pyre"
import { api, post, type Job, type Repo, type Team } from "../api"
import { href } from "../hooks/useRoute"
import { usePoll } from "../hooks/usePoll"
import { ago } from "../ui/format"

// `repo` is missing only for the briefing, which belongs to no project.
export type InboxItem = { key: string; repo?: Repo; kind: "review" | "failed" | "verify" | "automation" | "team" | "briefing" | "release"; title: string; detail: string; link: string; job?: Job; at: number }
type ScheduleLite = { id: string; repo: string; name: string; action?: string; lastNote: string | null; lastRun: number | null; enabled: boolean }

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
      items.push({ key: `verify-${r.root}-${last.id}`, repo: r, kind: "verify", title: `${r.name} fails verification`, detail: (last.failedFeatures ?? []).slice(0, 4).join(", ") || "Open the run for details.", link: href.repo(r.id, "runs", last.id), at: Date.parse(last.at) / 1000 })
    }
  }
  for (const r of repos) {
    const t = r.team
    if (!t) continue
    const parts = [t.decisions && `${t.decisions} decision${t.decisions > 1 ? "s" : ""} to make`, t.blocked && `${t.blocked} task${t.blocked > 1 ? "s" : ""} stuck`, t.review && `${t.review} to review`, t.keys && `${t.keys} key${t.keys > 1 ? "s" : ""} to enter`, !t.running && t.pausedReason && `paused: ${t.pausedReason}`].filter(Boolean)
    if (parts.length) items.push({ key: `team-${r.root}`, repo: r, kind: "team", title: `${r.name} team needs you`, detail: parts.join(", "), link: href.repo(r.id, "team"), at: Date.now() / 1000 })
  }
  for (const r of repos) {
    if (r.ship?.deployText) items.push({ key: `deploy-${r.root}`, repo: r, kind: "release", title: `${r.name}: a deploy needs you`, detail: r.ship.deployText, link: href.repo(r.id, "release"), at: Date.now() / 1000 })
  }
  for (const sch of schedules) {
    // A briefing forge could not request (a failed chief turn shows in the Briefing chat instead).
    if (sch.action === "briefing" && sch.enabled && sch.lastNote?.startsWith("failed:")) {
      items.push({ key: `briefing-${sch.lastRun}`, kind: "briefing", title: "The daily briefing failed", detail: sch.lastNote.slice(8, 160), link: href.dept("office"), at: sch.lastRun ?? 0 })
    }
    const repo = byRoot.get(sch.repo)
    if (repo && sch.enabled && sch.lastNote?.startsWith("failed:")) {
      items.push({ key: `sched-${sch.id}-${sch.lastRun}`, repo, kind: "automation", title: `Automation failed: ${sch.name}`, detail: sch.lastNote.slice(8, 160), link: href.repo(repo.id, "automations"), at: sch.lastRun ?? 0 })
    }
  }
  return items.sort((a, b) => b.at - a.at)
}

const go = (link: string) => () => { location.hash = link }

function TeamRows({ repo, lit }: { repo: Repo; lit: boolean }) {
  const data = usePoll(() => api<{ team: Team | null }>(`/api/repos/${repo.id}/team`), 5000, `inbox-team-${repo.id}`)
  const team = data.data?.team
  if (!team) return data.error ? <ListRow glyph="stuck" href={href.repo(repo.id, "team")} title={`${repo.name} team needs you`} meta={`Could not load the details: ${data.error}`} /> : null
  const link = href.repo(repo.id, "team")
  const open = team.decisions.filter((d) => !d.answer)
  const keys = (team.keys ?? []).filter((k) => !k.isSet)
  const rest = [team.tasks.filter((t) => t.status === "blocked").length, team.tasks.filter((t) => t.status === "review" && !t.pr).length]
  return (
    <>
      {open.map((d, i) => (
        <ListRow key={d.id} glyph="waiting" href={link} title={`${repo.name} asks: ${d.question}`} meta={`Decision ${d.id}, asked ${ago(d.asked)}${d.why ? `. ${d.why}` : ""}`} actions={<><Button size="sm" variant="ghost" onClick={go(link)}>Open</Button><Button size="sm" lit={lit && i === 0} variant={lit && i === 0 ? "primary" : "secondary"} onClick={go(link)}>Answer</Button></>} />
      ))}
      {keys.length > 0 && <ListRow glyph="waiting" href={link} title={`${repo.name} needs ${keys.length} key${keys.length > 1 ? "s" : ""}`} meta={keys.map((k) => k.name).join(", ")} actions={<Button size="sm" variant="secondary" onClick={go(link)}>Enter keys</Button>} />}
      {(rest[0]! > 0 || rest[1]! > 0 || (!team.running && team.pausedReason)) && (
        <ListRow glyph={rest[0] ? "stuck" : "waiting"} href={link} title={`${repo.name} team`} meta={[rest[0] && `${rest[0]} stuck`, rest[1] && `${rest[1]} to review`, !team.running && team.pausedReason && `paused: ${team.pausedReason}`].filter(Boolean).join(", ")} actions={<Button size="sm" variant="ghost" onClick={go(link)}>Open</Button>} />
      )}
    </>
  )
}

const glyph: Record<InboxItem["kind"], GlyphState> = { review: "done", failed: "stuck", verify: "stuck", automation: "stuck", team: "waiting", briefing: "stuck", release: "stuck" }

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
  const teams = items.filter((it) => it.kind === "team")
  const others = items.filter((it) => it.kind !== "team")
  const deciding = teams.find((it) => (it.repo?.team?.decisions ?? 0) > 0)
  return (
    <div className="grid max-w-5xl gap-6">
      <PageHeader title="Needs you" sub="Only what is waiting on you, across every repository." />
      <ErrorNote error={error} />
      {items.length === 0 ? (
        <EmptyState>Nothing needs you.</EmptyState>
      ) : (
        <List label="Needs you">
          {teams.map((it) => it.repo && <TeamRows key={it.key} repo={it.repo} lit={it === deciding} />)}
          {others.map((it, i) => {
            const main = !deciding && i === 0
            const meta = `${it.detail}, ${ago(it.at)}`
            const actions = it.kind === "review" && it.job ? (
              <>
                <Button size="sm" variant="ghost" onClick={go(it.link)}>Review</Button>
                <Button size="sm" lit={main} variant={main ? "primary" : "secondary"} onClick={() => void act(it.job!, "approve")}>{it.job.worktree ? "Merge" : "Approve"}</Button>
                {!it.job.worktree && <Button size="sm" variant="ghost" onClick={() => void act(it.job!, "dismiss")}>Dismiss</Button>}
              </>
            ) : it.kind === "failed" && it.job ? (
              <>
                <Button size="sm" variant="secondary" onClick={go(it.link)}>Open the log</Button>
                {!it.job.worktree && <Button size="sm" variant="ghost" onClick={() => void act(it.job!, "dismiss")}>Dismiss</Button>}
              </>
            ) : it.kind === "verify" ? (
              <Button size="sm" lit={main} variant={main ? "primary" : "secondary"} onClick={go(it.link)}>See evidence</Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={go(it.link)}>{it.kind === "briefing" ? "Open Office of the chief" : it.kind === "release" ? "Open Release" : "Open the automation"}</Button>
            )
            const title = it.kind === "review" ? `${it.repo?.name}: an agent finished "${it.title}"` : it.kind === "failed" ? `${it.repo?.name}: an agent stopped on "${it.title}"` : it.title
            return <ListRow key={it.key} glyph={glyph[it.kind]} href={it.link} title={title} meta={meta} actions={actions} />
          })}
        </List>
      )}
    </div>
  )
}
