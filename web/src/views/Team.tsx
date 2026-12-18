import { useState, type DragEvent, type ReactNode } from "react"
import { ActionCard, AttachButton, Badge, Banner, Board, Bracket, Button, Card, ChatMessage, ChatThread, Collapsible, Composer, EmptyState, ErrorNote, FireProgress, Input, List, ListRow, Pipeline, SettingRow, SplitView, TaskCard, Tabs, Textarea, Timeline, type GlyphState, type Stage } from "../pyre"
import { api, post, put, type Decision, type KeyNeed, type Models, type Team as TeamT, type TeamTask } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { useScrollToEnd } from "../hooks/useScrollToEnd"
import { useAttachments } from "../hooks/useAttachments"
import { JobLog } from "../ui/JobLog"
import { ago } from "../ui/format"
import { PendingChips, SentChips } from "../ui/AttachmentChips"
import { FileLinks, Markdown } from "../ui/Markdown"
import { ModelPicker } from "../ui/ModelPicker"
import { helperBody } from "../ui/cardTitles"
import { useStopped } from "../ui/useStopped"
import { HelperCard } from "./Chat"
import type { RepoProps } from "./RepoView"

const columns: { title: string; statuses: TeamTask["status"][]; tone?: "danger" }[] = [
  { title: "To do", statuses: ["todo"] },
  { title: "Building", statuses: ["working"] },
  { title: "Checking", statuses: ["verifying", "merging", "review"] },
  { title: "Stuck", statuses: ["blocked"], tone: "danger" },
]

const shortModel = (m: string | null | undefined) => (m ? m.replace(/^opencode:/, "").replace(/^claude:$/, "Claude default").replace(/^claude:/, "") : "")
const firstLine = (s: string) => s.split("\n").map((l) => l.replace(/^[#>*\-\s]+/, "").trim()).find(Boolean) ?? ""

function useAct(reload: () => void) {
  const [error, setError] = useState<string | null>(null)
  const act = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      if (e instanceof Error && e.message.includes("already been answered")) reload()
    }
  }
  return { error, act }
}

function useDrop(onFiles: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false)
  const has = (e: DragEvent) => e.dataTransfer.types.includes("Files")
  return {
    dragging,
    handlers: {
      onDragOver: (e: DragEvent) => { if (has(e)) { e.preventDefault(); setDragging(true) } },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) },
      onDrop: (e: DragEvent) => { if (has(e)) { e.preventDefault(); setDragging(false); onFiles([...e.dataTransfer.files]) } },
    },
  }
}

function ModelFields({ models, onChange }: { models: Models; onChange: (m: Models) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <ModelPicker label="Lead" value={models.lead} onChange={(lead) => onChange({ ...models, lead })} hint="Plans, reports to you, asks only real decisions." />
      <ModelPicker label="Workers" value={models.worker} onChange={(worker) => onChange({ ...models, worker })} hint="Build one task each, in their own worktree." />
      <ModelPicker label="Verifier" value={models.verifier} onChange={(verifier) => onChange({ ...models, verifier })} hint="Checks each task independently. Read-only." />
      <ModelPicker label="Sparks and Judge" value={models.reviewer} onChange={(reviewer) => onChange({ ...models, reviewer })} hint="Review each task's diff before it merges. Empty: the workers' model." />
    </div>
  )
}

export function TeamSetup({ repoId, reload }: { repoId: number; reload: () => void }) {
  const [brief, setBrief] = useState("")
  const [models, setModels] = useState<Models>({ lead: "", worker: "", verifier: "", reviewer: "" })
  const { error, act } = useAct(reload)
  return (
    <Card title="Start a team on this repository">
      <p className="max-w-[70ch] text-muted">A lead plans from your brief and keeps planning. Workers build each task in their own worktree, an independent verifier checks it, and forge merges it only when the repository's checks pass and the touched features are verified. You read the lead's reports and answer only the decisions it cannot make.</p>
      <Textarea label="Brief" rows={8} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="What to build, for whom, what matters most, what is out of scope." />
      <ModelFields models={models} onChange={setModels} />
      <ErrorNote error={error} />
      <Button className="justify-self-start" lit={brief.trim().length >= 20} disabled={brief.trim().length < 20} onClick={() => void act(() => post(`/api/repos/${repoId}/team`, { brief, models, start: true }))}>Start the team</Button>
    </Card>
  )
}

const AUTHORS: Record<string, string> = { lead: "Lead", orchestrator: "Chief of staff", delegate: "Helper (read-only)", routine: "Department routine (yours)", "chief-routine": "Department routine (chief of staff)" }

type Line = TeamT["chat"][number]

// A line of the lead chat or a decision thread. In the lead chat (`repo` given) a helper result has its card and log
// link, and an orchestrator line links to the chat it came from, as in the main chat.
function Said({ by, at, text, files, job, fromChat, repo }: Line & { repo?: { id: number; name: string } }) {
  if (by === "owner") {
    return (
      <div className="grid justify-items-end gap-2">
        {text && <ChatMessage from="you">{text}</ChatMessage>}
        <SentChips files={files ?? []} />
      </div>
    )
  }
  return (
    <ChatMessage from="agent" author={`${AUTHORS[by] ?? "Forge"}, ${ago(at)}`} glyph={!AUTHORS[by] ? undefined : job && job.state !== "ok" ? "stuck" : "done"}>
      {text && <Markdown text={job ? helperBody(text) : text} />}
      {job && repo && <HelperCard id={job.id} title={job.title} repoName={repo.name} repoId={repo.id} state={job.state} />}
      {fromChat && <a className="text-label text-flame hover:underline [overflow-wrap:anywhere]" href={href.chat(fromChat.id)}>From the chat: {fromChat.title}</a>}
      <SentChips files={files ?? []} />
    </ChatMessage>
  )
}

export function DecisionCard({ repoId, d, lit, reload, project }: { repoId: number; d: Decision; lit: boolean; reload: () => void; project?: string }) {
  const [text, setText] = useState("")
  const { error, act } = useAct(reload)
  const att = useAttachments()
  const drop = useDrop((f) => void att.add(f))
  const send = (answer: string, ask = false) => !att.busy && act(async () => { await post(`/api/repos/${repoId}/team/decisions/${encodeURIComponent(d.id)}`, { answer, ask, files: att.ids }); setText(""); att.clear() })
  const ready = (Boolean(text.trim()) || att.ids.length > 0) && !att.busy
  const waiting = d.thread?.at(-1)?.by === "owner"
  return (
    <div {...drop.handlers} className={drop.dragging ? "outline-2 outline-offset-2 outline-spark" : undefined}>
      <ActionCard tone="ember" glyph="waiting" eyebrow={`${project ? project + " · " : ""}Decision ${d.id}, asked ${ago(d.asked)}`} title={d.question}>
        {d.why && <p className="text-muted">{d.why}</p>}
        {(d.thread ?? []).length > 0 && <div className="grid gap-3 border-l border-line-strong pl-3">{d.thread.map((m, i) => <Said key={i} {...m} />)}</div>}
        {waiting && <p role="status" className="text-flame">The lead will reply here shortly.</p>}
        {d.options.length > 0 && <div className="flex flex-wrap gap-2">{d.options.map((o) => <Button key={o} size="sm" variant="secondary" className="h-auto! min-h-8 max-w-full whitespace-normal! [overflow-wrap:anywhere]" disabled={att.busy} onClick={() => void send(o)}>{o}</Button>)}</div>}
        {att.items.length > 0 && <div className="flex flex-wrap gap-2"><PendingChips att={att} /></div>}
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (ready) void send(text) }}>
          <div className="min-w-48 flex-1">
            <Input aria-label={`Answer or ask about ${d.id}`} placeholder="Or write your own answer" value={text} onChange={(e) => setText(e.target.value)} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void att.add([...e.clipboardData.files]) } }} />
          </div>
          <AttachButton onFiles={(f) => void att.add(f)} />
          <Button type="submit" size="sm" lit={lit && ready} variant={lit ? "primary" : "secondary"} disabled={!ready}>Answer</Button>
          <Button size="sm" variant="ghost" disabled={!ready} onClick={() => void send(text, true)}>Ask the lead</Button>
        </form>
        <ErrorNote error={error} />
      </ActionCard>
    </div>
  )
}

function AnsweredDecisions({ repoId, list, reload }: { repoId: number; list: Decision[]; reload: () => void }) {
  const { error, act } = useAct(reload)
  if (!list.length) return null
  return (
    <Collapsible summary="Decisions you made" count={list.length}>
      {list.map((d) => (
        <div key={d.id} className="grid gap-2 border-b border-line pb-3 last:border-0 last:pb-0">
          <span className="text-label text-muted">{d.id}: {d.question}</span>
          <span className="flex flex-wrap items-center justify-between gap-2"><span>{d.answer}</span><Button size="sm" variant="ghost" onClick={() => void act(() => post(`/api/repos/${repoId}/team/decisions/${encodeURIComponent(d.id)}`, { answer: "", reopen: true }))}>Change answer</Button></span>
          {(d.thread ?? []).length > 0 && <div className="grid gap-3 border-l border-line-strong pl-3">{d.thread.map((m, i) => <Said key={i} {...m} />)}</div>}
        </div>
      ))}
      <ErrorNote error={error} />
    </Collapsible>
  )
}

function LeadChat({ repoId, team, lit, reload }: { repoId: number; team: TeamT; lit: boolean; reload: () => void }) {
  const [text, setText] = useState("")
  const { error, act } = useAct(reload)
  const att = useAttachments()
  const chat = team.chat ?? []
  const repo = { id: repoId, name: team.repo.split("/").filter(Boolean).at(-1) ?? team.repo }
  const typing = team.leadTyping || chat.at(-1)?.by === "owner"
  const box = useScrollToEnd<HTMLDivElement>(`${chat.length}-${typing}`)
  const [sending, setSending] = useState(false)
  const ready = (Boolean(text.trim()) || att.ids.length > 0) && !att.busy && !sending
  const send = () => {
    if (!ready) return
    setSending(true)
    void act(async () => {
      await post(`/api/repos/${repoId}/team/chat`, { text, files: att.ids })
      setText("")
      att.clear()
    }).finally(() => setSending(false))
  }
  const setLead = (lead: string) => void act(async () => {
    const fresh = await api<{ team: TeamT | null }>(`/api/repos/${repoId}/team`)
    await put(`/api/repos/${repoId}/team`, { models: { ...(fresh.team?.models ?? team.models), lead } })
  })
  return (
    <section aria-label="Talk to the lead" className="grid min-w-0 gap-3">
      <div ref={box} tabIndex={0} role="region" aria-label="Lead chat history" className="grid max-h-[28rem] gap-4 overflow-y-auto">
        {chat.length === 0 ? (
          <p className="text-muted">Ask the lead anything, or tell it what to add, change or drop. It answers from the code and the plan, and changes the board itself. It never edits code: workers do.</p>
        ) : (
          <ChatThread label="Chat with the lead">{chat.map((m, i) => <Said key={i} {...m} repo={repo} />)}</ChatThread>
        )}
        {(team.helpers ?? []).map((h) => <HelperCard key={h.id} id={h.id} title={h.title} repoName={repo.name} repoId={repoId} state="running" last={h.last} />)}
        {typing && <p role="status" className="text-label text-spark">The lead is replying…</p>}
        {(team.intake ?? []).length > 0 && <p className="text-label text-muted">Waiting to plan from: {(team.intake ?? []).map((i) => i.source).join("; ")}</p>}
      </div>
      <Composer
        label="Message the lead"
        placeholder="Ask the lead, or say what to change"
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onSubmit={send}
        onFiles={(f) => void att.add(f)}
        busy={att.busy}
        files={<PendingChips att={att} />}
        tools={<><AttachButton onFiles={(f) => void att.add(f)} /><ModelPicker value={team.models.lead} onChange={setLead} label={undefined} /></>}
        action={<Button size="sm" lit={lit && ready} variant={lit ? "primary" : "secondary"} disabled={!ready} onClick={send}>Send</Button>}
      />
      <ErrorNote error={error} />
    </section>
  )
}

function KeyRow({ repoId, k, reload }: { repoId: number; k: KeyNeed; reload: () => void }) {
  const [value, setValue] = useState("")
  const [shown, setShown] = useState(false)
  const [override, setOverride] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const { error, act } = useAct(reload)
  const looksWrong = (() => {
    if (!k.pattern || !value.trim()) return false
    try { return !new RegExp(k.pattern).test(value.trim()) } catch { return false }
  })()
  const save = () => act(async () => {
    const res = await post<{ message: string }>(`/api/repos/${repoId}/team/keys/${encodeURIComponent(k.name)}`, { value })
    setValue("")
    setOverride(false)
    setSaved(res.message)
  })
  return (
    <SettingRow
      name={<code>{k.name}</code>}
      help={k.isSet ? `Set in ${k.file}` : `Goes into ${k.file}`}
      aside={saved ? <span role="status" className="text-success">Saved</span> : k.isSet ? <span className="text-success">Set</span> : <span className="text-spark">Needed</span>}
    >
      <div className="grid gap-2">
        {k.why && <p className="text-label text-muted">{k.why}</p>}
        {k.help && !k.isSet && <Markdown text={k.help} />}
        {k.example && <p className="text-label text-muted">Looks like: <code className="text-spark">{k.example}</code></p>}
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim() && (!looksWrong || override)) void save() }}>
          <div className="min-w-48 flex-1">
            <Input aria-label={`Value for ${k.name}`} type={k.secret && !shown ? "password" : "text"} autoComplete="off" spellCheck={false} placeholder={k.isSet ? "Enter a new value to replace it" : k.secret ? "Paste the secret (hidden, never shown again)" : "Paste the value"} value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          {k.secret && <Button size="sm" variant="ghost" aria-pressed={shown} onClick={() => setShown((s) => !s)}>{shown ? "Hide" : "Show"}</Button>}
          <Button type="submit" size="sm" variant="secondary" disabled={!value.trim() || (looksWrong && !override)}>{k.isSet ? "Replace" : "Save"}</Button>
        </form>
        {looksWrong && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-label text-danger">
            This does not look like the expected value{k.example ? <> (for example <code>{k.example}</code>)</> : null}.
            {!override && <Button size="sm" variant="ghost" onClick={() => setOverride(true)}>Save it anyway</Button>}
          </div>
        )}
        {saved && <p role="status" className="text-label text-success">{saved}. Forge never shows it again.</p>}
        <ErrorNote error={error} />
      </div>
    </SettingRow>
  )
}

function KeysPanel({ repoId, keys, reload }: { repoId: number; keys: KeyNeed[]; reload: () => void }) {
  const needed = keys.filter((k) => !k.isSet)
  const set = keys.filter((k) => k.isSet)
  if (!keys.length) return <EmptyState>The lead has not asked for any keys.</EmptyState>
  return (
    <div className="grid gap-3">
      <p className="text-label text-muted">Values go straight into the git-ignored env file in the repository and in every worktree the agents use. They are never shown again, never sent to the agents' instructions, and never committed.</p>
      {needed.length > 0 && <Card flush title="Keys the team needs">{needed.map((k) => <KeyRow key={k.name + k.file} repoId={repoId} k={k} reload={reload} />)}</Card>}
      {set.length > 0 && <Collapsible summary="Keys you set" count={set.length}><Card flush>{set.map((k) => <KeyRow key={k.name + k.file} repoId={repoId} k={k} reload={reload} />)}</Card></Collapsible>}
    </div>
  )
}

function stuckReason(task: TeamTask): string {
  if (task.note) return `Blocked: ${task.note}.`
  const last = [...task.verdicts].reverse().find((v) => !v.pass)
  if (!last) return "The verifier could not give a verdict."
  if (last.by === "gate" && /CONFLICT|conflict/.test(last.notes)) return "It could not be merged: it conflicts with work already on main."
  if (last.by === "gate") return "Forge's own checks refused to merge it."
  if (last.by === "runtime") return "Its agent stopped before finishing."
  if (last.by === "sparks") return "The Sparks found problems the Judge confirmed, on every try."
  const fails = task.verdicts.filter((v) => !v.pass && v.by === "verifier").length
  return `The verifier rejected it${fails > 1 ? ` ${fails} times` : ""}.`
}

function jobLabel(j: { kind: string; title?: string }): string {
  if (j.kind === "verify-agent") return "Verifier"
  if (j.kind === "review-agent") return j.title?.startsWith("Judge") ? "Judge" : (j.title?.match(/^Spark \([a-z]+\)/)?.[0] ?? "Spark")
  if (j.kind === "plumbing") return "Setup fix"
  return "Worker"
}

const byLabel: Record<string, string> = { verifier: "Verifier", sparks: "Sparks", gate: "Forge's merge check", runtime: "Agent run", main: "Forge's main check" }

function waitsFor(team: TeamT, task: TeamTask): string[] {
  const target = (id: string) => {
    let t = team.tasks.find((x) => x.id === id)
    for (let i = 0; i < 20 && t?.replacedBy; i++) t = team.tasks.find((x) => x.id === t!.replacedBy) ?? t
    return t
  }
  return task.deps.map(target).filter((t): t is TeamTask => Boolean(t) && t!.status !== "done" && t!.status !== "cancelled").map((t) => t.id)
}

function card(repoId: number, team: TeamT, task: TeamTask, selected: boolean) {
  const live = task.status === "verifying" && task.verifyJob ? team.jobs[task.verifyJob] : task.workerJob ? team.jobs[task.workerJob] : undefined
  const waits = task.status === "todo" ? waitsFor(team, task) : []
  const glyph: GlyphState = { todo: waits.length ? "waiting" : "idle", working: "building", verifying: "verifying", merging: "verifying", review: "waiting", blocked: task.awaitingLead ? "thinking" : "stuck", done: "done", cancelled: "idle" }[task.status] as GlyphState
  // A setup-fix task can be stuck before its tries are used (it needs code, or the owner's decision).
  const tries = task.kind === "plumbing" && task.attempts < team.maxAttempts ? undefined : `${team.maxAttempts} of ${team.maxAttempts}`
  const tag = task.kind === "setup" ? "setup" : task.status === "blocked" ? tries : task.status === "review" ? (task.pr ? `PR #${task.pr}` : "review") : task.attempts > 0 ? `try ${task.attempts + 1} of ${team.maxAttempts}` : undefined
  const note: [string, "muted" | "flame" | "danger" | "spark"] | undefined =
    task.status === "blocked" ? (task.awaitingLead ? ["The lead is deciding what to do with it", "flame"] : [stuckReason(task), "danger"])
    : task.status === "merging" ? ["Forge is checking and merging", "flame"]
    : task.status === "review" && task.pr ? [task.note || `Pull request #${task.pr} open`, "muted"]
    : task.status === "review" ? [task.note || "Passed: waits for your review", "spark"]
    : task.status === "verifying" && task.round ? ["With the Sparks", "muted"]
    : task.status === "verifying" && !task.verifyJob ? ["Waiting for a verifier", "muted"]
    : (task.status === "working" || task.status === "verifying") && live?.status === "running" && live.last ? [live.last, "muted"]
    : task.held?.length && task.note ? [task.note, "muted"]
    : waits.length ? [`Starts after ${waits.join(", ")}`, "muted"]
    : task.note ? [task.note, "muted"] : undefined
  return <TaskCard key={task.id} id={task.id} glyph={glyph} tag={tag} tagTone={task.status === "blocked" && !task.awaitingLead ? "danger" : task.status === "review" && !task.pr ? "spark" : undefined} title={task.title} note={note?.[0]} noteTone={note?.[1]} selected={selected} href={href.repo(repoId, "team", task.id)} />
}

function TaskView({ repoId, task, team, reload, slug, ships }: { repoId: number; task: TeamTask; team: TeamT; reload: () => void; slug?: string | null; ships?: boolean }) {
  const [note, setNote] = useState("")
  const { error, act } = useAct(reload)
  const action = (a: string) => act(() => post(`/api/repos/${repoId}/team/tasks/${encodeURIComponent(task.id)}`, { action: a, note }))
  const events = [
    ...task.jobs.flatMap((id) => {
      const j = team.jobs[id]
      return j ? [{ at: j.started, tone: "work" as const, text: `${jobLabel(j)} started on ${shortModel(j.model) || "the default model"}` }] : []
    }),
    ...task.verdicts.map((v) => ({ at: v.at, tone: v.pass ? ("ok" as const) : ("fail" as const), text: `${byLabel[v.by] ?? v.by} ${v.pass ? "passed it" : "rejected it"}${v.attempt ? ` on try ${v.attempt}` : ""}${!v.pass && firstLine(v.notes) ? `: ${firstLine(v.notes)}` : ""}` })),
  ].sort((a, b) => a.at - b.at)
  const canRetry = task.status === "blocked" || (task.status === "cancelled" && !task.replacedBy)
  const canCancel = task.status === "blocked" || task.status === "todo"
  return (
    <div className="grid gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-1">
          <span className="text-label text-muted">{task.id}</span>
          <h2 className="text-title font-bold [overflow-wrap:anywhere]">{task.title}</h2>
        </div>
        <Button size="sm" variant="ghost" onClick={() => { location.hash = href.repo(repoId, "team") }}>Close</Button>
      </div>
      {task.status === "blocked" && (
        <Banner tone="danger" title={task.attempts < team.maxAttempts ? "Stuck" : `Stuck after ${team.maxAttempts} tries`}>
          {stuckReason(task)} {task.awaitingLead ? "The lead is looking at it now and will replace it, cancel it, or leave it for you." : "The lead left it for you: try again with a note, or cancel it."}
        </Banner>
      )}
      {task.outside && <p className="border-l border-spark/50 pl-3 text-muted">Planned from outside text: {task.outside}</p>}
      {task.note && <p className="border-l border-line-strong pl-3 text-muted">{task.note}{task.replacedBy && <> <a className="text-flame hover:underline" href={href.repo(repoId, "team", task.replacedBy)}>Open {task.replacedBy}</a></>}</p>}
      {task.feedback && task.status === "blocked" && <Collapsible summary="What the verifier said last" defaultOpen><Markdown text={task.feedback} /></Collapsible>}
      {events.length > 0 && (
        <div className="grid gap-2">
          <span className="text-label text-muted uppercase">What happened</span>
          <Timeline items={events.map((e) => ({ tone: e.tone, text: <span>{e.text} <span className="text-muted">{ago(e.at)}</span></span> }))} />
        </div>
      )}
      {task.description && <div className="grid gap-1"><span className="text-label text-muted uppercase">Done when</span><Markdown text={task.description} /></div>}
      {task.acceptance.length > 0 && <ul className="grid list-[square] gap-1 pl-5 marker:text-line-strong">{task.acceptance.map((a) => <li key={a}>{a}</li>)}</ul>}
      {task.deps.length > 0 && <p className="text-label text-muted">Depends on {task.deps.join(", ")}</p>}
      {task.verdicts.length > 0 && (
        <Collapsible summary="Verdicts in full" count={task.verdicts.length}>
          {[...task.verdicts].reverse().map((v, i) => (
            <div key={i} className="grid gap-1 border-b border-line pb-3 last:border-0 last:pb-0">
              <span className="flex items-center gap-2 text-label"><Badge tone={v.pass ? "success" : "danger"}>{v.pass ? "pass" : "fail"}</Badge>{byLabel[v.by] ?? v.by}{v.attempt ? `, try ${v.attempt}` : ""}<span className="text-muted">{ago(v.at)}</span></span>
              <Markdown text={v.notes || "(no notes)"} />
            </div>
          ))}
        </Collapsible>
      )}
      {task.jobs.length > 0 && (
        <div className="grid gap-2">
          {[...task.jobs].reverse().map((id, i) => {
            const j = team.jobs[id]
            return (
              <Collapsible key={id} defaultOpen={i === 0 && j?.status === "running"} summary={<span className="flex items-center gap-2"><Badge tone={j?.status === "running" ? "live" : j?.status === "ok" ? "success" : "danger"}>{j?.status ?? "?"}</Badge>{j ? `${jobLabel(j)} log` : "Log"}<span className="text-muted">{j ? ago(j.started) : ""}</span></span>}>
                <JobLog id={id} height="h-[360px]" onDone={reload} />
              </Collapsible>
            )
          })}
        </div>
      )}
      {task.pr && slug && <p className="text-muted"><a className="text-flame hover:underline" href={`https://github.com/${slug}/pull/${task.pr}`} target="_blank" rel="noreferrer">Pull request #{task.pr} on GitHub</a></p>}
      {task.status === "review" && !task.pr && task.workerJob && <p className="text-muted">{ships ? "Ship it or send it back" : "Auto-merge is off"}: <a className="text-flame hover:underline" href={href.repo(repoId, "runs", task.workerJob)}>review the work</a>.</p>}
      {(canRetry || canCancel) && (
        <div className="grid gap-2 border-t border-line pt-4">
          {canRetry && <Textarea label="Note for the worker" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What to do differently this time" />}
          <div className="flex flex-wrap gap-2">
            {canRetry && <Button size="sm" onClick={() => void action("retry")}>{note.trim() ? "Try again with note" : "Try again"}</Button>}
            {canCancel && <Button size="sm" variant="ghost" onClick={() => void action("cancel")}>Cancel task</Button>}
          </div>
          <p className="text-label text-muted">{canRetry ? `Try again gives it ${team.maxAttempts} new tries ${task.status === "cancelled" ? "on a fresh branch (the cancelled work is not reused)" : "in the same worktree"}. ` : ""}{canCancel ? "Cancel drops it, and the lead plans around it." : ""}</p>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  )
}

const PHONE_FILTERS: { id: string; label: string; statuses: TeamTask["status"][] }[] = [
  { id: "stuck", label: "Stuck", statuses: ["blocked"] },
  { id: "live", label: "Live", statuses: ["working", "verifying", "merging", "review"] },
  { id: "todo", label: "To do", statuses: ["todo"] },
  { id: "done", label: "Done", statuses: ["done", "cancelled"] },
]

function PhoneBoard({ repoId, team, item }: { repoId: number; team: TeamT; item?: string }) {
  const count = (id: string) => team.tasks.filter((t) => PHONE_FILTERS.find((f) => f.id === id)!.statuses.includes(t.status)).length
  const [filter, setFilter] = useState(() => PHONE_FILTERS.find((f) => count(f.id) > 0)?.id ?? "todo")
  const list = team.tasks.filter((t) => PHONE_FILTERS.find((f) => f.id === filter)!.statuses.includes(t.status))
  return (
    <div className="grid gap-3 md:hidden">
      <Tabs variant="segmented" label="Show tasks" active={filter} onSelect={setFilter} items={PHONE_FILTERS.map((f) => ({ id: f.id, label: f.label, count: f.id === "done" ? undefined : count(f.id) }))} />
      {list.length ? <div className="grid gap-2">{(filter === "done" ? [...list].reverse() : list).map((t) => card(repoId, team, t, t.id === item))}</div> : <EmptyState>Nothing here.</EmptyState>}
    </div>
  )
}

function Panel({ repoId, team, reload }: { repoId: number; team: TeamT; reload: () => void }) {
  const [tab, setTab] = useState("lead")
  const open = team.decisions.filter((d) => !d.answer)
  const needed = (team.keys ?? []).filter((k) => !k.isSet).length
  const [latest, ...older] = [...team.reports].reverse()
  return (
    <div className="grid gap-4">
      <Tabs variant="segmented" label="Team panel" active={tab} onSelect={setTab} items={[{ id: "lead", label: "Lead", count: open.length }, { id: "keys", label: "Keys", count: needed }, { id: "reports", label: "Reports" }, { id: "activity", label: "Activity" }]} />
      {tab === "lead" && (
        <>
          {open.map((d, i) => <DecisionCard key={d.id} repoId={repoId} d={d} lit={i === 0} reload={reload} />)}
          <AnsweredDecisions repoId={repoId} list={team.decisions.filter((d) => d.answer)} reload={reload} />
          <LeadChat repoId={repoId} team={team} lit={open.length === 0} reload={reload} />
        </>
      )}
      {tab === "keys" && <KeysPanel repoId={repoId} keys={team.keys ?? []} reload={reload} />}
      {tab === "reports" && (latest ? (
        <div className="grid gap-3">
          <span className="text-label text-muted">Latest, {ago(latest.at)}</span>
          <Markdown text={latest.text} />
          {older.length > 0 && <Collapsible summary="Earlier reports" count={older.length}>{older.map((r) => <div key={r.at} className="grid gap-1 border-b border-line pb-3 last:border-0"><span className="text-label text-muted">{ago(r.at)}</span><Markdown text={r.text} /></div>)}</Collapsible>}
        </div>
      ) : <EmptyState>The lead writes a report each time it plans.</EmptyState>)}
      {tab === "activity" && (
        <ul className="grid gap-1.5">
          {[...team.events].reverse().slice(0, 80).map((e, i) => (
            <li key={i} className="grid grid-cols-[72px_1fr] gap-2 text-label">
              <span className="text-muted">{ago(e.at)}</span>
              <span className="[overflow-wrap:anywhere]">{e.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function stages(team: TeamT): Stage[] {
  const lead = team.leadJob ? team.jobs[team.leadJob] : undefined
  const by = (s: TeamTask["status"][]) => team.tasks.filter((t) => s.includes(t.status))
  const working = by(["working"])
  const verifying = by(["verifying"])
  const stuck = by(["blocked"])
  const merging = by(["merging"])
  const done = by(["done"])
  const ids = (list: TeamTask[]) => list.slice(0, 3).map((t) => t.id).join(", ")
  const lines = (...l: (ReactNode | false)[]) => l.filter((x): x is ReactNode => Boolean(x))
  return [
    { name: "Lead", glyph: lead?.status === "running" ? "thinking" : "idle", lines: lines(lead?.status === "running" ? (lead.last ?? "Planning") : team.done ? "Done planning" : "Waiting for work", shortModel(team.models.lead) || "default model") },
    { name: `Workers ${working.length}/${team.maxAgents}`, glyph: working.length ? "building" : "idle", lines: lines(working.length ? ids(working) : "Nothing building") },
    { name: "Verifier", glyph: verifying.length ? "verifying" : stuck.length ? "stuck" : "idle", warn: stuck.length > 0, lines: lines(verifying.length ? `Checking ${ids(verifying)}` : "Nothing to check", stuck.length > 0 && `${ids(stuck)} stuck`) },
    { name: "Gate", glyph: merging.length ? "verifying" : "idle", lines: lines(merging.length ? `Merging ${ids(merging)}` : "Nothing waiting") },
    { name: "main", glyph: "done", lines: lines(`${done.length} merged`) },
  ]
}

export function Team({ repo, item, reload: reloadRepo }: RepoProps) {
  const data = usePoll(() => api<{ team: TeamT | null }>(`/api/repos/${repo.id}/team`), 3000, `team-${repo.id}`)
  const reload = () => { void data.reload(); reloadRepo() }
  const { error, act } = useAct(reload)
  const stopped = useStopped()
  const team = data.data?.team
  if (data.data && !team) return <TeamSetup repoId={repo.id} reload={reload} />
  if (!team) return <ErrorNote error={data.error} />
  const selected = team.tasks.find((t) => t.id === item)
  const counted = team.tasks.filter((t) => t.status !== "cancelled")
  const done = team.tasks.filter((t) => t.status === "done" || t.status === "cancelled")
  const doneCount = counted.filter((t) => t.status === "done").length
  const stuck = team.tasks.filter((t) => t.status === "blocked").length
  const lead = team.leadJob ? team.jobs[team.leadJob] : undefined
  const waiting = team.running && (team.waitingFor ?? []).length > 0
  const fileHref = (path: string) => `/api/repos/${repo.id}/files/${path.split("/").map(encodeURIComponent).join("/")}`
  const board = team.tasks.length === 0 ? (
    <EmptyState>{lead?.status === "running" ? "The lead is reading the brief and planning the first tasks." : "No tasks yet. Start the team."}</EmptyState>
  ) : (
    <div className="grid gap-4">
      <PhoneBoard repoId={repo.id} team={team} item={item} />
      <div className="hidden md:block"><Board
        columns={columns.map((c) => {
          const list = team.tasks.filter((t) => c.statuses.includes(t.status))
          return { title: c.title, tone: c.tone, count: list.length, children: list.map((t) => card(repo.id, team, t, t.id === item)) }
        })}
        done={item === "done" ? undefined : { count: doneCount, href: href.repo(repo.id, "team", "done") }}
      /></div>
      {item === "done" && (
        <Collapsible className="max-md:hidden" summary="Done" count={done.length} defaultOpen>
          <List label="Done tasks">
            {[...done].reverse().map((t) => <ListRow key={t.id} glyph={t.status === "done" ? "done" : "idle"} href={href.repo(repo.id, "team", t.id)} title={`${t.id} ${t.title}`} meta={t.status === "cancelled" ? (t.note ?? (t.replacedBy ? `Replaced by ${t.replacedBy}` : "Cancelled")) : t.finished ? `Merged ${ago(t.finished)}` : "Merged"} />)}
          </List>
          <a className="text-label text-flame hover:underline" href={href.repo(repo.id, "team")}>Hide done tasks</a>
        </Collapsible>
      )}
    </div>
  )
  return (
    <FileLinks.Provider value={fileHref}>
      <div className="grid gap-4">
        <Pipeline label="Team pipeline" stages={stages(team)} />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <FireProgress className="w-64" value={counted.length ? doneCount / counted.length : 0} label={`${doneCount} of ${counted.length} tasks done`} />
          <Bracket label="agents">{team.runningAgents}/{team.maxAgents}</Bracket>
          <Bracket label="spent">${team.costUsd.toFixed(2)}</Bracket>
          {stuck > 0 && <Bracket label="stuck">{stuck}</Bracket>}
          <span className="flex flex-wrap gap-2 sm:ml-auto">
            {team.running ? (
              <Button variant="secondary" size="sm" onClick={() => void act(() => put(`/api/repos/${repo.id}/team`, { running: false }))}>Pause team</Button>
            ) : (
              <Button size="sm" lit={!stopped} onClick={() => void act(() => put(`/api/repos/${repo.id}/team`, { running: true }))}>{team.done ? "Keep improving" : "Start team"}</Button>
            )}
            {stopped && <span className="self-center text-label text-spark">Workers wait: everything is stopped.</span>}
            <Button variant="ghost" size="sm" disabled={Boolean(team.leadJob) || team.reportRequested} onClick={() => void act(() => post(`/api/repos/${repo.id}/team/meeting`, {}))}>{team.reportRequested ? "Report requested…" : team.leadJob ? "The lead is writing…" : "Ask for a report"}</Button>
          </span>
        </div>
        {waiting && <Banner tone="waiting" title="Waiting for you">The team has nothing it can build until you answer {team.waitingFor.join(", ")}.</Banner>}
        {!team.running && team.pausedReason && <Banner tone="danger" title="Forge paused the team">{team.pausedReason}</Banner>}
        <ErrorNote error={error} />
        <SplitView
          main={board}
          detailLabel={selected ? "Task details" : "Team panel"}
          detail={selected ? <TaskView key={selected.id} repoId={repo.id} task={selected} team={team} reload={reload} slug={repo.ship?.slug} ships={(repo.ship?.level ?? "local") !== "local"} /> : <Panel repoId={repo.id} team={team} reload={reload} />}
        />
      </div>
    </FileLinks.Provider>
  )
}
