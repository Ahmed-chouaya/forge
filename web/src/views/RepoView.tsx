import { Badge, Tabs } from "../pyre"
import type { Job, Repo } from "../api"
import { href, type Route } from "../hooks/useRoute"
import { Empty, PageTitle } from "../ui/bits"
import { Overview } from "./Overview"
import { Agents } from "./Agents"
import { Features } from "./Features"
import { RulesDebt } from "./RulesDebt"
import { RepoSettings } from "./RepoSettings"
import { Automations } from "./Automations"
import { Team } from "./Team"

export type RepoProps = { repo: Repo; jobs: Job[]; reload: () => void; item?: string }

export function RepoView({ repo, route, jobs, reload }: { repo: Repo; route: Extract<Route, { page: "repo" }>; jobs: Job[]; reload: () => void }) {
  const awaiting = jobs.filter((j) => (j.kind === "agent" || j.kind === "rule") && !j.team && j.status !== "running" && !j.review).length
  const t = repo.team
  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "team", label: "Team", count: t ? t.decisions + t.blocked + t.review + (t.keys ?? 0) : 0 },
    { id: "agents", label: "Agents", count: awaiting },
    { id: "features", label: "Features" },
    { id: "rules", label: "Rules & debt" },
    { id: "automations", label: "Automations" },
    { id: "settings", label: "Settings" },
  ].map((t) => ({ ...t, href: href.repo(repo.id, t.id) }))
  const props = { repo, jobs, reload, item: route.item }
  const s = repo.stats
  return (
    <div className="grid gap-6">
      <PageTitle eyebrow={repo.root} title={repo.name}>
        {s?.branch && <Badge>{s.branch}</Badge>}
        {s && s.dirty > 0 && <Badge tone="fire">{s.dirty} uncommitted</Badge>}
      </PageTitle>
      <Tabs items={tabs} active={route.tab} />
      {!repo.exists ? (
        <Empty>This folder no longer exists. Remove it in Settings.</Empty>
      ) : !s?.initialized && route.tab !== "settings" ? (
        <Overview {...props} />
      ) : route.tab === "team" ? (
        <Team {...props} />
      ) : route.tab === "agents" ? (
        <Agents {...props} />
      ) : route.tab === "features" ? (
        <Features {...props} />
      ) : route.tab === "rules" ? (
        <RulesDebt {...props} />
      ) : route.tab === "automations" ? (
        <Automations {...props} />
      ) : route.tab === "settings" ? (
        <RepoSettings {...props} />
      ) : (
        <Overview {...props} />
      )}
    </div>
  )
}
