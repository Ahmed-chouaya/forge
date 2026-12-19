import { useState } from "react"
import { Badge, Button, Card, Composer, EmptyState, ErrorNote, FireProgress, List, ListRow, Switch, Table, Td, Tr } from "../pyre"
import { api, post, put, type Debt, type Rules, type ForgeConfig, type Run } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import type { RepoProps } from "./RepoView"
import { RuleIdeas } from "./RuleIdeas"

function Trend({ points }: { points: { at: string; debt: number }[] }) {
  if (points.length < 2) return <p className="text-label text-muted">The trend appears after a few checks.</p>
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
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-20 w-full rounded-lg border border-line bg-bg" role="img" aria-label={`Lint debt went from ${values[0]} to ${values.at(-1)} over the last ${values.length} checks`}>
        <polyline points={line} fill="none" stroke="var(--color-spark)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex justify-between text-label text-muted"><span>{values[0]}</span><span>last {values.length} checks</span><span>{values.at(-1)}</span></figcaption>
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
    if (!correction.trim()) return
    setError(null)
    try {
      const res = await post<{ job: string }>(`/api/repos/${repo.id}/jobs`, { kind: "rule", prompt: correction })
      setCorrection("")
      reload()
      location.hash = href.repo(repo.id, "runs", res.job)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  const d = debt.data
  const checks = config.data?.checks ?? []
  return (
    <div className="grid gap-6">
      {!d ? <EmptyState>No baseline yet. Run a check.</EmptyState> : (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
            <div className="grid gap-1">
              <span className="text-label text-muted">Lint debt</span>
              <span className="flex items-baseline gap-2"><b className="text-head tabular-nums">{d.now}</b><span className="text-muted">left of {d.initial}</span></span>
            </div>
            <FireProgress className="min-w-64 flex-1" value={d.initial ? (d.initial - d.now) / d.initial : 0} label="Paid down" />
          </div>
          <p className="max-w-[68ch] text-muted">Debt only goes down. Fixing a violation lowers it for good, and new code can never add to it.</p>
          <Trend points={d.trend} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Table label="Debt by rule" columns={[{ label: "Rule" }, { label: "Left", className: "text-right" }]}>
              {d.byRule.map((r) => <Tr key={r.rule}><Td>{r.rule}</Td><Td className="text-right tabular-nums">{r.count}</Td></Tr>)}
            </Table>
            <Table label="Files with most debt" columns={[{ label: "File with most debt" }, { label: "Left", className: "text-right" }]}>
              {d.topFiles.map((f) => <Tr key={f.file}><Td><span className="block max-w-[360px] truncate" title={f.file}>{f.file}</span></Td><Td className="text-right tabular-nums">{f.count}</Td></Tr>)}
            </Table>
          </div>
        </div>
      )}
      <Card flush title="Checks" action={<a className="text-label text-flame hover:underline" href={href.repo(repo.id, "settings")}>Edit in Settings</a>}>
        {checks.length === 0 ? <div className="p-4"><EmptyState>No checks yet: add your team's tools in Settings, or copy a preset.</EmptyState></div> : (
          <List className="border-0" label="Checks">
            {checks.map((c) => {
              const last = lastCheck.data?.checks?.find((x) => x.name === c.name)
              const kind = c.format === "exit" ? "pass or fail" : `${c.format}, ${c.ratchet === false ? "every finding fails" : "ratcheted"}`
              return (
                <ListRow
                  key={c.name}
                  glyph={!last ? "idle" : last.ok ? "done" : "stuck"}
                  title={c.name}
                  meta={[c.command, kind, last && c.format !== "exit" ? `${last.problems} finding(s) last run` : null, last?.error].filter(Boolean).join(", ")}
                  actions={last ? <Badge tone={last.ok ? "success" : "danger"}>{last.ok ? "passed" : "failed"}</Badge> : <Badge>not run</Badge>}
                />
              )
            })}
          </List>
        )}
      </Card>
      {(rules.data?.rules ?? []).length > 0 && (
        <Card flush title="Rules in .oxlintrc.json">
          <List className="border-0" label="Lint rules">
            {(rules.data?.rules ?? []).map((r) => <ListRow key={r.name} title={r.name} meta={r.on ? "On" : "Off"} actions={<Switch label={r.name} labelHidden checked={r.on} onCheckedChange={(on) => void toggleRule(r.name, on)} />} />)}
          </List>
        </Card>
      )}
      <Card title="Make a rule from a correction">
        <p className="max-w-[68ch] text-muted">Say what you had to correct. An agent turns it into a check in this repository's own tools, records existing cases as debt, proves it fires, and commits. New code can never break it again.</p>
        <Composer
          label="What did you have to correct?"
          placeholder="Agents keep fetching data inside client components"
          value={correction}
          onChange={(e) => setCorrection(e.target.value)}
          onSubmit={() => void makeRule()}
          action={<Button size="sm" lit={Boolean(correction.trim())} disabled={!correction.trim()} onClick={() => void makeRule()}>Make rule</Button>}
        />
        <ErrorNote error={error ?? rules.error} />
      </Card>
      <RuleIdeas repoId={repo.id} reload={reload} />
    </div>
  )
}
