import { useState } from "react"
import { Badge, Button, Card } from "../pyre"
import { api, post } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { ErrorNote, JobLog } from "../ui/bits"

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
    const res = await post<{ job: string }>(`/api/repos/${repoId}/jobs`, { kind: "rule", prompt: `${idea.rule}\n\nWhy: ${idea.why ?? ""}\nThe owner said: ${(idea.examples ?? []).slice(0, 3).map((e) => `"${e}"`).join(" · ")}` })
    await post(`/api/repos/${repoId}/rule-ideas/ignore`, { title: idea.title })
    reload()
    location.hash = href.repo(repoId, "agents", res.job)
  })
  const ignore = (idea: Idea) => act(async () => {
    await post(`/api/repos/${repoId}/rule-ideas/ignore`, { title: idea.title })
    await data.reload()
  })

  return (
    <Card title="Rule ideas from your corrections">
      <p className="text-xs text-muted">Reads the messages you wrote to Claude Code in this repository's checkouts, finds the corrections a lint rule could enforce, and lists them here. Nothing changes until you click Make rule. Costs at most $2.</p>
      <Button variant="secondary" size="sm" disabled={running} onClick={() => void mine()}>{running ? "Reading your history…" : d?.job ? "Read my history again" : "Read my Claude Code history"}</Button>
      <ErrorNote error={error ?? data.error} />
      {(watching ?? (d?.status === "running" ? d.job : null)) && <JobLog id={(watching ?? d!.job)!} height="h-40" onDone={() => { setWatching(null); void data.reload() }} />}
      {d?.job && !running && d.ideas.length === 0 && <p className="text-sm text-muted">No new rule ideas: the corrections found are covered, or not something a lint rule can check.</p>}
      {d && d.ideas.length > 0 && (
        <ul className="grid gap-3">
          {d.ideas.map((idea) => (
            <li key={idea.title} className="grid gap-2 border border-line bg-bg p-3 [overflow-wrap:anywhere]">
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-bold">{idea.title}</span>
                {idea.count ? <Badge tone="fire">{idea.count}×</Badge> : null}
              </div>
              <p className="text-xs text-ink/90">{idea.rule}</p>
              {idea.why && <p className="text-xs text-muted">{idea.why}</p>}
              {(idea.examples ?? []).length > 0 && (
                <details className="text-xs text-muted">
                  <summary className="cursor-pointer select-none hover:text-ink focus-visible:outline-2 focus-visible:outline-flame">What you said</summary>
                  <ul className="mt-2 grid gap-1 border-l-2 border-line-strong pl-3">{idea.examples!.slice(0, 4).map((e, i) => <li key={i}>"{e}"</li>)}</ul>
                </details>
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
