import { Badge, EmptyState, PageHeader, Tabs } from "../pyre"
import type { Job, Repo } from "../api"
import { href, useRepositoryTabs, type Route } from "../hooks/useRoute"
import { Runs, UpdateSetupBanner, isAgentTask } from "./Runs"
import { Quality } from "./Quality"
import { RepoSettings } from "./RepoSettings"
import { Automations } from "./Automations"
import { Release } from "./Release"
import { Team } from "./Team"

export type RepoProps = { repo: Repo; jobs: Job[]; reload: () => void; item?: string }

export function RepoView({ repo, route, jobs, reload }: { repo: Repo; route: Extract<Route, { page: "repo" }>; jobs: Job[]; reload: () => void }) {
  useRepositoryTabs(route.tab)
  const awaiting = jobs.filter((j) => isAgentTask(j) && j.status !== "running" && !j.review).length
  const t = repo.team
  const tabs = [
    { id: "team", label: "Team", count: t ? t.decisions + t.blocked + t.review + (t.keys ?? 0) : 0 },
    { id: "runs", label: "Runs", count: awaiting },
    { id: "quality", label: "Quality" },
    { id: "automations", label: "Automations" },
    { id: "release", label: "Release", count: repo.ship?.held || repo.ship?.deployText ? 1 : 0 },
    { id: "settings", label: "Settings" },
  ].map((x) => ({ ...x, href: href.repo(repo.id, x.id) }))
  const props = { repo, jobs, reload, item: route.item }
  const s = repo.stats
  return (
    <div className="grid gap-6">
      <PageHeader
        title={repo.name}
        sub={<span className="text-label font-mono">{repo.root}</span>}
        actions={<>{s?.branch && <Badge>{s.branch}</Badge>}{s && s.dirty > 0 && <Badge tone="spark">{s.dirty} uncommitted</Badge>}</>}
      />
      <Tabs label="Repository" items={tabs} active={route.tab} />
      <UpdateSetupBanner repo={repo} jobs={jobs} />
      {!repo.exists ? (
        <EmptyState>This folder no longer exists. Remove it in Settings.</EmptyState>
      ) : !s?.initialized && route.tab !== "settings" ? (
        <Runs {...props} />
      ) : route.tab === "runs" ? (
        <Runs {...props} />
      ) : route.tab === "quality" ? (
        <Quality {...props} />
      ) : route.tab === "automations" ? (
        <Automations {...props} />
      ) : route.tab === "release" ? (
        <Release {...props} />
      ) : route.tab === "settings" ? (
        <RepoSettings {...props} />
      ) : (
        <Team {...props} />
      )}
    </div>
  )
}
