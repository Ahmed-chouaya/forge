import { useState } from "react"
import { Badge, Button, Card, Collapsible, ErrorNote } from "../pyre"
import { api, post } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { JobLog } from "../ui/JobLog"

type Idea = { title: string; rule: string; why?: string; examples?: string[]; count?: number }
type Ideas = { job: string | null; status: string | null; ideas: Idea[] }

export function RuleIdeas({ repoId, reload }: { repoId: number; reload: () => void }) {
  const data = usePoll(() => api<Ideas>(`/api/repos/${repoId}/rule-ideas`), 0, `ideas-${repoId}`)
  const [error, setError] = useState<string | null>(null)
  const [watching, setWatching] = useState<string | null>(null)
  const d = data.data
  const running = d?.status === "running" || Boolean(watching)
  const act = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const mine = () => act(async () => {
    const res = await post<{ job: string }>(`/api/repos/${repoId}/mine`, {})
    setWatching(res.job)
  })
  const make = (idea: Idea) => act(async () => {
    const res = await post<{ job: string }>(`/api/repos/${repoId}/jobs`, { kind: "rule", prompt: `${idea.rule}\n\nWhy: ${idea.why ?? ""}\nThe owner said: ${(idea.examples ?? []).slice(0, 3).map((e) => `"${e}"`).join(", ")}` })
    await post(`/api/repos/${repoId}/rule-ideas/ignore`, { title: idea.title })
    reload()
    location.hash = href.repo(repoId, "runs", res.job)
  })
  const ignore = (idea: Idea) => act(async () => {
    await post(`/api/repos/${repoId}/rule-ideas/ignore`, { title: idea.title })
    await data.reload()
  })

  return (
    <Card title="Rule ideas from your corrections">
      <p className="max-w-[68ch] text-muted">Reads the messages you wrote to Claude Code in this repository's checkouts, finds the corrections a lint rule could enforce, and lists them here. Nothing changes until you click Make rule. Costs at most $2.</p>
      <Button className="justify-self-start" variant="secondary" size="sm" disabled={running} onClick={() => void mine()}>{running ? "Reading your history…" : d?.job ? "Read my history again" : "Read my Claude Code history"}</Button>
      <ErrorNote error={error ?? data.error} />
      {(watching ?? (d?.status === "running" ? d.job : null)) && <JobLog id={(watching ?? d!.job)!} height="h-40" onDone={() => { setWatching(null); void data.reload() }} />}
      {d?.job && !running && d.ideas.length === 0 && <p className="text-muted">No new rule ideas: the corrections found are covered, or not something a lint rule can check.</p>}
      {d && d.ideas.length > 0 && (
        <ul className="grid gap-3">
          {d.ideas.map((idea) => (
            <li key={idea.title} className="grid gap-2 rounded-lg border border-line bg-bg p-3 [overflow-wrap:anywhere]">
              <div className="flex items-start justify-between gap-2">
                <span className="font-bold">{idea.title}</span>
                {idea.count ? <Badge tone="spark">{idea.count} times</Badge> : null}
              </div>
              <p>{idea.rule}</p>
              {idea.why && <p className="text-muted">{idea.why}</p>}
              {(idea.examples ?? []).length > 0 && (
                <Collapsible summary="What you said"><ul className="grid gap-1 border-l border-line-strong pl-3 text-muted">{idea.examples!.slice(0, 4).map((e, i) => <li key={i}>"{e}"</li>)}</ul></Collapsible>
              )}
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void make(idea)}>Make rule</Button>
                <Button size="sm" variant="ghost" onClick={() => void ignore(idea)}>Ignore</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
