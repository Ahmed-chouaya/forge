import { useState } from "react"
import { Button, Card, FireProgress, Switch, Textarea, cn, Badge } from "../pyre"
import { api, post, put, type Debt, type Rules, type ForgeConfig, type Run } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { ErrorNote, Empty, td, th } from "../ui/bits"
import type { RepoProps } from "./RepoView"
import { RuleIdeas } from "./RuleIdeas"

function Trend({ points }: { points: { at: string; debt: number }[] }) {
  if (points.length < 2) return <p className="text-xs text-muted">The trend appears after a few checks.</p>
  const values = points.slice(-60).map((p) => p.debt)
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = max - min || 1
  const w = 600
  const h = 80
  const step = w / (values.length - 1)
  const line = values.map((v, i) => `${(i * step).toFixed(1)},${(h - 4 - ((v - min) / span) * (h - 8)).toFixed(1)}`).join(" ")
  return (
    <figure className="grid gap-1">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-20 w-full border border-line bg-bg" role="img" aria-label={`Lint debt went from ${values[0]} to ${values.at(-1)} over the last ${values.length} checks`}>
        <polyline points={line} fill="none" stroke="var(--color-spark)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex justify-between text-[11px] text-muted"><span>{values[0]}</span><span>last {values.length} checks</span><span>{values.at(-1)}</span></figcaption>
    </figure>
  )
}

export function RulesDebt({ repo, reload }: RepoProps) {
  const rules = usePoll(() => api<Rules>(`/api/repos/${repo.id}/rules`), 0, `rules-${repo.id}`)
  const debt = usePoll(() => api<Debt>(`/api/repos/${repo.id}/debt`), 10000, `debt-${repo.id}`)
  const config = usePoll(() => api<ForgeConfig>(`/api/repos/${repo.id}/config`), 0, `cfg-${repo.id}`)
  const lastCheck = usePoll(async () => (await api<Run[]>(`/api/repos/${repo.id}/runs?limit=50`)).find((r) => r.kind === "check" && r.checks) ?? null, 15000, `lastcheck-${repo.id}`)
  const [correction, setCorrection] = useState("")
  const [error, setError] = useState<string | null>(null)
  const toggleRule = async (name: string, on: boolean) => {
    setError(null)
    try { await put(`/api/repos/${repo.id}/rules`, { name, on }); await rules.reload() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  const makeRule = async () => {
    setError(null)
    try {
      const res = await post<{ job: string }>(`/api/repos/${repo.id}/jobs`, { kind: "rule", prompt: correction })
      setCorrection("")
      reload()
      location.hash = href.repo(repo.id, "agents", res.job)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  const d = debt.data

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div className="grid content-start gap-6">
        <Card title="Make a rule from a correction">
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void makeRule() }}>
            <Textarea label="What did you have to correct?" rows={4} value={correction} onChange={(e) => setCorrection(e.target.value)} placeholder="Agents keep fetching data inside client components; data loading belongs in server components." />
            <p className="text-xs text-muted">An agent turns it into a check in this repository's own tools (a rule for your linter, a Semgrep rule, or a small script check), records existing cases as debt, proves it fires, and commits. New code can never break it again.</p>
            <Button type="submit" lit={Boolean(correction.trim())} disabled={!correction.trim()}>Make rule</Button>
          </form>
        </Card>
        <RuleIdeas repoId={repo.id} reload={reload} />
        <Card title="Checks" action={<a className="text-xs text-flame underline-offset-4 hover:underline" href={href.repo(repo.id, "settings")}>edit</a>}>
          {(config.data?.checks ?? []).length === 0 && <p className="text-sm text-muted">No checks yet: add your team's tools in Settings, or copy a preset.</p>}
          <ul className="grid gap-px border border-line bg-line">
            {(config.data?.checks ?? []).map((c) => {
              const last = lastCheck.data?.checks?.find((x) => x.name === c.name)
              return (
                <li key={c.name} className="grid gap-1 bg-surface px-3 py-2">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold">{c.name}</span>
                    {last ? <Badge tone={last.ok ? "success" : "danger"}>{last.ok ? "ok" : "fail"}</Badge> : <Badge>not run</Badge>}
                  </span>
                  <span className="truncate text-xs text-muted" title={c.command}>{c.command}</span>
                  <span className="text-xs text-muted">{c.format === "exit" ? "pass/fail" : `${c.format} · ${c.ratchet === false ? "every finding fails" : "ratcheted"}`}{last && c.format !== "exit" ? ` · ${last.problems} finding(s) last run` : ""}{last?.error ? ` · ${last.error}` : ""}</span>
                </li>
              )
            })}
          </ul>
          <ErrorNote error={error ?? rules.error} />
          {(rules.data?.rules ?? []).length > 0 && (
            <div className="grid gap-2">
              <span className="text-[11px] text-muted uppercase">Rules in .oxlintrc.json</span>
              <ul className="grid gap-px border border-line bg-line">
                {(rules.data?.rules ?? []).map((r) => (
                  <li key={r.name} className={cn("bg-surface px-3 py-2", !r.on && "[&_label]:text-muted")}>
                    <Switch checked={r.on} onCheckedChange={(on) => void toggleRule(r.name, on)} label={r.name} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>
      <div className="grid content-start gap-6">
        <Card title="Lint debt">
          {!d ? (
            <Empty>No baseline yet. Run a check.</Empty>
          ) : (
            <>
              <div className="flex items-baseline gap-3">
                <span className="text-[32px] font-bold tabular-nums">{d.now}</span>
                <span className="text-sm text-muted">left of {d.initial} recorded at the start. Debt only goes down: fixing a violation lowers it for good.</span>
              </div>
              <FireProgress value={d.initial ? (d.initial - d.now) / d.initial : 0} label="Paid down" />
              <Trend points={d.trend} />
            </>
          )}
        </Card>
        {d && (
          <div className="grid gap-6 2xl:grid-cols-2">
            <section className="grid content-start gap-2">
              <h2 className="text-xs font-bold uppercase">By rule</h2>
              <table className="w-full border-collapse border border-line bg-surface">
                <thead><tr><th className={th}>Rule</th><th className={cn(th, "text-right")}>Left</th></tr></thead>
                <tbody>{d.byRule.map((r) => <tr key={r.rule}><td className={td}>{r.rule}</td><td className={cn(td, "text-right tabular-nums")}>{r.count}</td></tr>)}</tbody>
              </table>
            </section>
            <section className="grid content-start gap-2">
              <h2 className="text-xs font-bold uppercase">Most debt</h2>
              <table className="w-full border-collapse border border-line bg-surface">
                <thead><tr><th className={th}>File</th><th className={cn(th, "text-right")}>Left</th></tr></thead>
                <tbody>{d.topFiles.map((f) => <tr key={f.file}><td className={cn(td, "max-w-[360px] truncate")} title={f.file}>{f.file}</td><td className={cn(td, "text-right tabular-nums")}>{f.count}</td></tr>)}</tbody>
              </table>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
