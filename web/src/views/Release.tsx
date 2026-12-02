import { useState } from "react"
import { Banner, Button, Card, Dialog, EmptyState, ErrorNote, Input, List, ListRow, Select, SettingRow, Table, Td, Textarea, Tr, useSaveQueue } from "../pyre"
import { api, post, put, type Pr, type Raise, type Ship, type ShipState } from "../api"
import { usePoll } from "../hooks/usePoll"
import { ago } from "../ui/format"
import type { RepoProps } from "./RepoView"

const LEVELS = [
  { value: "local", label: "Local: nothing leaves this machine" },
  { value: "pr", label: "Pull request: push verified work and open a pull request" },
  { value: "main", label: "Land on main: land verified work on main after CI" },
]
const RANK: Record<Ship["level"], number> = { local: 0, pr: 1, main: 2 }
const OUTSIDE = [
  { value: "pr", label: "Stop at a pull request" },
  { value: "local", label: "Wait for my Ship it" },
  { value: "main", label: "Land on main like other tasks" },
]
const CI_WAIT = [
  { value: "wait", label: "Wait for CI" },
  { value: "none", label: "No CI: land after forge's own checks" },
]
const SECRETS = "If GitHub's checks run on forge's branches with secret values, a task can change the code they run. Keep secrets in protected environments or exclude forge/** from such checks."
const short = (sha: string | null) => (sha ? sha.slice(0, 10) : "")
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
const prState = (p: Pr) =>
  ({ pending: "waiting for CI", green: "CI green", reship: "being updated", rework: "back with its worker", owner: `waits for you: ${p.why ?? ""}`, stop: "stops at a pull request" } as Record<string, string>)[p.ci ?? ""] ?? ""

/** What the raise check found, in the words of the dialog (Technical Plan §2). */
function RaiseReport({ r, base, level, from }: { r: Raise; base: string; level: Ship["level"]; from: Ship["level"] }) {
  const toMain = level === "main"
  if (!r.ok) {
    return (
      <div className="grid gap-2">
        <p>Forge cannot ship this project {toMain ? "to main" : "by pull request"} yet:</p>
        <ul className="grid list-disc gap-1 pl-5">{r.problems.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
    )
  }
  const local = r.localOwn + r.localOtherCount
  const ships = toMain ? "land on main after CI" : "ship by pull request"
  return (
    <div className="grid gap-3">
      {r.create ? (
        <p>Creates the private repository {r.create} with your gh login and uploads all of {base} ({plural(r.commits, "commit")}, including {plural(r.localOwn, "forge settings commit")}).</p>
      ) : (
        <p>github.com/{r.slug}, base {base}.{toMain && r.ci ? ` ${r.ci}.` : ""}</p>
      )}
      {r.warnings.length > 0 && <ul className="grid list-disc gap-1 pl-5 text-danger">{r.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      {!r.create && local > 0 && (
        <div className="grid gap-1">
          <p>
            Your {base} has {[r.localOwn > 0 && plural(r.localOwn, "forge settings commit"), r.localOtherCount > 0 && plural(r.localOtherCount, "other commit")].filter(Boolean).join(" and ")} GitHub does not have; they stay on this machine and forge never builds on them.
          </p>
          {r.localOther.length > 0 && <ul className="grid list-disc gap-0.5 pl-5 text-muted">{r.localOther.map((c) => <li key={c} className="[overflow-wrap:anywhere]">{c}</li>)}</ul>}
        </div>
      )}
      {r.inProgress > 0 && (
        <p>{from === "local" && local > 0 && !r.create ? `${plural(r.inProgress, "task")} in progress started from your ${base} and will go back to the lead to be rebuilt on GitHub's version.` : `${plural(r.inProgress, "task")} in progress will ${ships}.`}</p>
      )}
      <p className="text-muted">{SECRETS}</p>
    </div>
  )
}

export function Release({ repo, reload }: RepoProps) {
  const state = usePoll(() => api<ShipState>(`/api/repos/${repo.id}/ship`), 10000, `ship-${repo.id}`)
  const s = state.data
  const saves = useSaveQueue()
  // Edits in progress; null shows the saved value.
  const [baseDraft, setBase] = useState<string | null>(null)
  const [askDraft, setAsk] = useState<string | null>(null)
  const [outsideDraft, setOutside] = useState<Ship["outsideTextLevel"] | null>(null)
  const [requiredDraft, setRequired] = useState<string | null>(null)
  const [waitDraft, setWait] = useState<boolean | null>(null)
  const [raise, setRaise] = useState<{ policy: Ship; check: Raise | null } | null>(null)
  const [accepting, setAccepting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!s) return state.error ? <ErrorNote error={state.error} /> : <EmptyState>Loading the ship policy…</EmptyState>

  const base = baseDraft ?? s.policy.base
  const ask = askDraft ?? s.policy.ask.join("\n")
  const outside = outsideDraft ?? s.policy.outsideTextLevel
  const savedCi = s.policy.ci ?? { wait: true, required: [] }
  const required = requiredDraft ?? savedCi.required.join("\n")
  const ciWait = waitDraft ?? savedCi.wait
  const above = s.policy.level !== "local"
  const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean)
  // Every save carries all edits on screen, so two quick saves never undo each other.
  const policyNow = (over: Partial<Ship>): Ship => ({ ...s.policy, base, ask: lines(ask), outsideTextLevel: outside, ci: { wait: ciWait, required: lines(required) }, ...over })
  const save = (field: string, over: Partial<Ship>) =>
    saves.run(field, async () => {
      await put(`/api/repos/${repo.id}/ship`, { policy: policyNow(over) })
      await state.reload()
      setBase(null)
      setAsk(null)
      setOutside(null)
      setRequired(null)
      setWait(null)
      reload()
    })
  const act = async (task: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await task()
      await state.reload()
      reload()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  const chooseLevel = async (choice: string) => {
    const level = choice as Ship["level"]
    if (RANK[level] <= RANK[s.policy.level]) return save("level", { level })
    const policy = policyNow({ level })
    setRaise({ policy, check: null })
    let check: Raise
    try {
      check = await post<Raise>(`/api/repos/${repo.id}/ship/check`, { policy })
    } catch (e) {
      check = { ok: false, slug: null, create: null, commits: 0, localOwn: 0, localOther: [], localOtherCount: 0, inProgress: 0, problems: [e instanceof Error ? e.message : String(e)], warnings: [], ci: "" }
    }
    // A late answer never reopens a dialog the owner closed (or one for another request).
    setRaise((r) => (r?.policy === policy ? { policy, check } : r))
  }
  const confirmRaise = async () => {
    const check = raise?.check
    if (!raise || !check) return
    // A creation is confirmed for exactly the repository and the commit count the dialog showed.
    const done = await act(() => put(`/api/repos/${repo.id}/ship`, { policy: raise.policy, confirmCreate: check.create ? { slug: check.create, commits: check.commits } : null }))
    if (done) setRaise(null)
  }
  const live = s.prs.filter((p) => p.state === "open" || p.state === "merged_on_github")
  const interrupted = (at: number, status: string) => status === "started" && at < s.started

  return (
    <div className="grid gap-6">
      <ErrorNote error={error} />
      {s.held && <Banner tone="danger" title="Shipping is stopped" action={<Button disabled={busy} onClick={() => void act(() => post(`/api/repos/${repo.id}/ship/resume`, {}))}>Resume shipping</Button>}>{s.held}</Banner>}
      {s.waiting.github && (
        <Banner
          title="GitHub changed forge's settings"
          action={<Button variant={s.held ? "secondary" : "primary"} disabled={busy} onClick={() => setAccepting(true)}>Accept GitHub's version</Button>}
        >
          {s.waiting.github}
          {s.waitingMerged > 0 && `. ${plural(s.waitingMerged, "merged task")} wait${s.waitingMerged === 1 ? "s" : ""} for your Accept`}
          {s.slug && s.waiting.githubSha && <> (<a className="underline hover:text-flame" href={`https://github.com/${s.slug}/commit/${s.waiting.githubSha}`} target="_blank" rel="noreferrer">commit {short(s.waiting.githubSha)}</a>)</>}
        </Banner>
      )}
      {s.waiting.main && <Banner>{s.waiting.main}</Banner>}

      <Card title="Ship policy" flush>
        <SettingRow name="Level" help="Local merges on this machine as today. Pull request pushes the exact commit forge verified to its own branch on GitHub and opens a pull request; people merge it there. Land on main also waits for CI on that commit, then moves GitHub's base forward to exactly it." aside={saves.note("level")}>
          <Select aria-label="Level" value={s.policy.level} options={LEVELS} onChange={(e) => void chooseLevel(e.target.value)} />
        </SettingRow>
        <SettingRow name="Base branch" help={above ? "Set the project to Local to change it." : "The branch on GitHub that pull requests target."} aside={saves.note("base")}>
          <Input aria-label="Base branch" value={base} readOnly={above} onChange={(e) => setBase(e.target.value)} onBlur={() => { if (!above && base !== s.policy.base) void save("base", {}) }} />
        </SettingRow>
        <SettingRow name="Ask before pushing" help="One pattern per line. Forge's settings files and protected paths always ask." aside={saves.note("ask")}>
          <Textarea aria-label="Ask before pushing" rows={3} value={ask} onChange={(e) => setAsk(e.target.value)} onBlur={() => {
            if (policyNow({}).ask.join("\n") !== s.policy.ask.join("\n")) void save("ask", {})
          }} />
        </SettingRow>
        <SettingRow name="Tasks planned from outside text" help="GitHub issues and research: how far forge takes such a task without you." aside={saves.note("outside")}>
          <Select aria-label="Tasks planned from outside text" value={outside} options={OUTSIDE} onChange={(e) => { const v = e.target.value as Ship["outsideTextLevel"]; setOutside(v); void save("outside", { outsideTextLevel: v }) }} />
        </SettingRow>
        <SettingRow name="CI before landing" help="Used at Land on main." aside={saves.note("ciWait")}>
          <Select aria-label="CI before landing" value={ciWait ? "wait" : "none"} options={CI_WAIT} onChange={(e) => { const v = e.target.value === "wait"; setWait(v); void save("ciWait", { ci: { wait: v, required: lines(required) } }) }} />
        </SettingRow>
        <SettingRow name="Required checks" help="Used at Land on main. One name per line. Empty: every check that runs. Naming them is safer." aside={saves.note("required")}>
          <Textarea aria-label="Required checks" rows={2} value={required} onChange={(e) => setRequired(e.target.value)} onBlur={() => {
            if (lines(required).join("\n") !== savedCi.required.join("\n")) void save("required", {})
          }} />
        </SettingRow>
      </Card>

      <Card title="Open pull requests" flush>
        {live.length === 0 ? (
          <p className="px-4 py-3.5 text-muted">{above ? "None open. Each task that passes its checks gets one." : "None. At Local nothing leaves this machine."}</p>
        ) : (
          <List label="Open pull requests" className="border-0">
            {live.map((p) => (
              <ListRow
                key={p.number}
                glyph={p.state === "merged_on_github" ? "waiting" : "verifying"}
                title={`${p.task ?? "Job"} ${p.title ?? ""} · #${p.number}${p.state === "merged_on_github" ? " · merged on GitHub, counts once you accept" : prState(p) ? ` · ${prState(p)}` : ""}`}
                meta={`${p.branch} · opened ${ago(p.opened)}`}
                actions={<a className="text-flame underline" href={p.url} target="_blank" rel="noreferrer" aria-label={`Pull request #${p.number} on GitHub`}>On GitHub</a>}
              />
            ))}
          </List>
        )}
      </Card>

      <Card title="Release log" flush>
        {s.log.length === 0 ? (
          <p className="px-4 py-3.5 text-muted">Nothing yet.</p>
        ) : (
          <Table label="Release log" columns={[{ label: "When" }, { label: "Step" }, { label: "Task" }, { label: "Commit" }, { label: "Status" }, { label: "Note" }]}>
            {s.log.map((l) => (
              <Tr key={l.id}>
                <Td className="whitespace-nowrap text-muted">{ago(l.at)}</Td>
                <Td>{l.kind}{l.number ? ` #${l.number}` : ""}</Td>
                <Td>{l.task ?? ""}</Td>
                <Td className="text-muted">{short(l.sha)}</Td>
                <Td className={l.status === "failed" ? "text-danger" : undefined}>{interrupted(l.at, l.status) ? "interrupted" : l.status}</Td>
                <Td className="[overflow-wrap:anywhere]">{l.note}</Td>
              </Tr>
            ))}
          </Table>
        )}
      </Card>

      <Dialog open={Boolean(raise)} onClose={() => setRaise(null)} title={raise?.policy.level === "main" ? "Land on main" : "Ship by pull request"}>
        {!raise?.check ? (
          <p className="text-muted">Forge checks the project and GitHub…</p>
        ) : (
          <>
            <RaiseReport r={raise.check} base={raise.policy.base} level={raise.policy.level} from={s.policy.level} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setRaise(null)}>Close</Button>
              {raise.check.ok && <Button disabled={busy} onClick={() => void confirmRaise()}>{raise.policy.level === "main" ? "Land on main" : raise.check.create ? `Create ${raise.check.create} and ship by pull request` : "Ship by pull request"}</Button>}
            </div>
          </>
        )}
      </Dialog>

      <Dialog open={accepting} onClose={() => setAccepting(false)} title="Accept GitHub's version">
        <p>{s.waiting.github}</p>
        {s.acceptPreview && <p>{s.acceptPreview}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setAccepting(false)}>Close</Button>
          <Button disabled={busy || !s.waiting.githubSha} onClick={() => void act(() => post(`/api/repos/${repo.id}/ship/accept`, { sha: s.waiting.githubSha })).then((ok) => ok && setAccepting(false))}>Accept GitHub's version</Button>
        </div>
      </Dialog>
    </div>
  )
}
