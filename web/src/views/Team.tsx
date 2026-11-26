import { useEffect, useRef, useState } from "react"
import { Badge, Button, Card, Input, Switch, Textarea, cn } from "../pyre"
import { api, post, put, uploadFile, uploadUrl, type Attachment, type Decision, type KeyNeed, type Models, type Team as TeamT, type TeamTask } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { Empty, ErrorNote, JobLog, ago } from "../ui/bits"
import { FileLinks, Markdown } from "../ui/Markdown"
import { ModelPicker } from "../ui/ModelPicker"
import type { RepoProps } from "./RepoView"

const columns: { title: string; statuses: TeamTask["status"][] }[] = [
  { title: "To do", statuses: ["todo"] },
  { title: "Building", statuses: ["working"] },
  { title: "Checking", statuses: ["verifying", "merging", "review"] },
  { title: "Stuck", statuses: ["blocked"] },
  { title: "Done", statuses: ["done", "cancelled"] },
]

const statusTone = (s: TeamTask["status"]) => (s === "done" ? "success" : s === "blocked" ? "danger" : s === "working" || s === "verifying" || s === "merging" ? "fire" : "neutral")
const shortModel = (m: string | null | undefined) => (m ? m.replace(/^opencode:/, "").replace(/^claude:$/, "Claude default").replace(/^claude:/, "") : "")

function useAct(reload: () => void) {
  const [error, setError] = useState<string | null>(null)
  const act = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return { error, act }
}

function ModelFields({ models, onChange, stacked = false }: { models: Models; onChange: (m: Models) => void; stacked?: boolean }) {
  return (
    <div className={cn("grid gap-4", !stacked && "sm:grid-cols-3")}>
      <ModelPicker label="Lead" value={models.lead} onChange={(lead) => onChange({ ...models, lead })} hint="Plans, reports to you, asks only real decisions." />
      <ModelPicker label="Workers" value={models.worker} onChange={(worker) => onChange({ ...models, worker })} hint="Build one task each, in their own worktree." />
      <ModelPicker label="Verifier" value={models.verifier} onChange={(verifier) => onChange({ ...models, verifier })} hint="Checks each task independently. Read-only." />
    </div>
  )
}

export function TeamSetup({ repoId, reload }: { repoId: number; reload: () => void }) {
  const [brief, setBrief] = useState("")
  const [models, setModels] = useState<Models>({ lead: "", worker: "", verifier: "" })
  const { error, act } = useAct(reload)
  return (
    <Card title="Start a team on this repository">
      <p className="max-w-[70ch] text-sm text-muted">A lead plans from your brief and keeps planning. Workers build each task in their own worktree, an independent verifier checks it, and forge merges it only when the repository's checks pass and the touched features are verified. You read the lead's reports and answer only the decisions it cannot make.</p>
      <Textarea label="Brief" rows={8} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="What to build, for whom, what matters most, what is out of scope." />
      <ModelFields models={models} onChange={setModels} />
      <ErrorNote error={error} />
      <Button lit={brief.trim().length >= 20} disabled={brief.trim().length < 20} onClick={() => void act(() => post(`/api/repos/${repoId}/team`, { brief, models, start: true }))}>Start the team</Button>
    </Card>
  )
}

function Thread({ d }: { d: Decision }) {
  if (!d.thread?.length) return null
  return (
    <ul className="grid gap-2 border-l-2 border-line pl-3">
      {d.thread.map((m, i) => (
        <li key={i} className="grid gap-0.5">
          <span className={cn("text-[11px] uppercase", m.by === "lead" ? "text-spark" : "text-muted")}>{m.by === "lead" ? "Lead" : m.by === "forge" ? "Forge" : "You"} · {ago(m.at)}</span>
          {m.text && (m.by === "owner" ? <p className="text-sm whitespace-pre-wrap">{m.text}</p> : <Markdown text={m.text} />)}
          {(m.files ?? []).length > 0 && <Files files={m.files!} />}
        </li>
      ))}
    </ul>
  )
}

function Files({ files, onRemove }: { files: Attachment[]; onRemove?: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <span key={f.id} className="relative grid gap-1 border border-line bg-bg p-1.5">
          <a href={uploadUrl(f)} target="_blank" rel="noreferrer" className="grid gap-1 focus-visible:outline-2 focus-visible:outline-flame" title={f.name}>
            {f.mime.startsWith("image/") ? <img src={uploadUrl(f)} alt={f.name} className="max-h-40 max-w-60 object-contain" /> : <span className="px-2 py-3 text-xs text-spark">{f.mime === "application/pdf" ? "PDF" : "TEXT"}</span>}
            <span className="max-w-60 truncate text-[11px] text-muted">{f.name} · {Math.max(1, Math.round(f.size / 1024))} KB</span>
          </a>
          {onRemove && <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onRemove(f.id)} className="absolute top-1 right-1 border border-line bg-bg px-1.5 text-xs text-muted hover:text-danger focus-visible:outline-2 focus-visible:outline-flame">×</button>}
        </span>
      ))}
    </div>
  )
}

/** Paste, drop or pick files; they upload at once and are sent with the next message. */
function useAttachments() {
  const [files, setFiles] = useState<Attachment[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const add = async (list: FileList | File[]) => {
    const picked = [...list]
    if (!picked.length) return
    setBusy(true)
    setError(null)
    try {
      for (const f of picked) {
        const a = await uploadFile(f)
        setFiles((prev) => [...prev, a])
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return { files, busy, error, add, remove: (id: string) => setFiles((f) => f.filter((x) => x.id !== id)), clear: () => setFiles([]) }
}

function Paperclip({ busy, onFiles }: { busy: boolean; onFiles: (f: FileList) => void }) {
  return (
    <label title={busy ? "Uploading…" : "Attach screenshots or files"} className={cn("absolute top-1 right-1 inline-flex size-8 cursor-pointer items-center justify-center text-muted transition-colors hover:text-flame focus-within:outline-2 focus-within:outline-flame", busy && "animate-pulse text-flame")}>
      <svg aria-hidden viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" strokeLinejoin="miter"><path d="M21 11.5 12.4 20.1a5.5 5.5 0 0 1-7.8-7.8l8.9-8.9a3.7 3.7 0 0 1 5.2 5.2l-8.9 8.9a1.8 1.8 0 0 1-2.6-2.6l8.3-8.3" /></svg>
      <span className="sr-only">{busy ? "Uploading…" : "Attach files"}</span>
      <input type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,.txt,.md,.csv,.json,.log" className="sr-only" onChange={(e) => { if (e.target.files) onFiles(e.target.files); e.target.value = "" }} />
    </label>
  )
}

/** The owner's direct line to the lead: questions, new work, changes to the plan. */
function LeadChat({ repoId, team, reload }: { repoId: number; team: TeamT; reload: () => void }) {
  const [text, setText] = useState("")
  const [dragging, setDragging] = useState(false)
  const { error, act } = useAct(reload)
  const att = useAttachments()
  const box = useRef<HTMLDivElement>(null)
  const chat = team.chat ?? []
  const typing = team.leadTyping || chat.at(-1)?.by === "owner"
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [chat.length, typing])
  const ready = Boolean(text.trim()) || att.files.length > 0
  const send = () => act(async () => { await post(`/api/repos/${repoId}/team/chat`, { text, files: att.files.map((f) => f.id) }); setText(""); att.clear() })
  return (
    <Card title="Talk to the lead" action={typing ? <span className="text-xs text-flame">the lead is replying…</span> : undefined}>
      <div
        className={cn("grid gap-3", dragging && "outline-2 outline-flame")}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true) } }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setDragging(false); void att.add(e.dataTransfer.files) } }}
      >
        <div ref={box} className="grid max-h-[28rem] gap-3 overflow-y-auto">
          {chat.length === 0 ? (
            <p className="text-sm text-muted">Ask the lead anything, or tell it what to add, change or drop. It answers from the code and the plan, and changes the board itself. It never edits code: workers do.</p>
          ) : (
            chat.map((m, i) => (
              <div key={i} className={cn("grid gap-1", m.by === "owner" ? "justify-items-end" : "")}>
                <span className={cn("text-[11px] uppercase", m.by === "lead" ? "text-spark" : "text-muted")}>{m.by === "lead" ? "Lead" : "You"} · {ago(m.at)}</span>
                <div className={cn("grid max-w-full gap-2 border px-3 py-2", m.by === "owner" ? "border-line-strong bg-surface-2" : "border-line bg-bg")}>
                  {m.text && (m.by === "owner" ? <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p> : <Markdown text={m.text} />)}
                  {(m.files ?? []).length > 0 && <Files files={m.files!} />}
                </div>
              </div>
            ))
          )}
        </div>
        {att.files.length > 0 && <Files files={att.files} onRemove={att.remove} />}
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (ready && !att.busy) void send() }}>
          <div className="relative min-w-0 flex-1">
            <Input aria-label="Message the lead" placeholder="Ask, or say what to add or change" value={text} onChange={(e) => setText(e.target.value)} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void att.add(e.clipboardData.files) } }} style={{ paddingRight: 44 }} />
            <Paperclip busy={att.busy} onFiles={att.add} />
          </div>
          <Button type="submit" size="sm" variant="secondary" disabled={!ready || att.busy}>Send</Button>
        </form>
        <ErrorNote error={error ?? att.error} />
      </div>
    </Card>
  )
}

function KeyCard({ repoId, k, reload }: { repoId: number; k: KeyNeed; reload: () => void }) {
  const [value, setValue] = useState("")
  const [shown, setShown] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [override, setOverride] = useState(false)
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
    <div className={cn("grid gap-2 border p-4", k.isSet ? "border-line" : "border-ember/60 bg-ember/5")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <code className="text-sm text-ink">{k.name}</code>
        <span className="text-xs text-muted">{k.isSet ? `set in ${k.file}` : `goes into ${k.file}`}</span>
      </div>
      {k.why && <p className="text-xs text-muted">{k.why}</p>}
      {k.help && !k.isSet && <Markdown text={k.help} />}
      {k.example && <p className="text-xs text-muted">Looks like: <code className="text-spark">{k.example}</code></p>}
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim() && (!looksWrong || override)) void save() }}>
        <div className="relative min-w-48 flex-1">
          <Input aria-label={`Value for ${k.name}`} type={k.secret && !shown ? "password" : "text"} autoComplete="off" spellCheck={false} placeholder={k.isSet ? "Enter a new value to replace it" : k.secret ? "Paste the secret (hidden, never shown again)" : "Paste the value"} value={value} onChange={(e) => setValue(e.target.value)} style={k.secret ? { paddingRight: 64 } : undefined} />
          {k.secret && <button type="button" onClick={() => setShown((s) => !s)} className="absolute top-1 right-1 h-8 px-2 text-[11px] text-muted uppercase hover:text-flame focus-visible:outline-2 focus-visible:outline-flame">{shown ? "Hide" : "Show"}</button>}
        </div>
        <Button type="submit" size="sm" variant="secondary" disabled={!value.trim() || (looksWrong && !override)}>{k.isSet ? "Replace" : "Save"}</Button>
      </form>
      {looksWrong && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-danger">
          This does not look like the expected value{k.example ? <> (for example <code>{k.example}</code>)</> : null}.
          {!override && <button type="button" className="underline hover:text-flame focus-visible:outline-2 focus-visible:outline-flame" onClick={() => setOverride(true)}>Save it anyway</button>}
        </p>
      )}
      {saved && <p role="status" className="text-xs text-success">{saved}. Forge never shows it again.</p>}
      <ErrorNote error={error} />
    </div>
  )
}

function KeysPanel({ repoId, keys, reload }: { repoId: number; keys: KeyNeed[]; reload: () => void }) {
  const needed = keys.filter((k) => !k.isSet)
  const set = keys.filter((k) => k.isSet)
  if (!keys.length) return null
  return (
    <section className="grid gap-3">
      {needed.length > 0 && <h2 className="text-xs font-bold uppercase">Keys the team needs <span className="font-normal text-flame">{needed.length}</span></h2>}
      {needed.length > 0 && <p className="max-w-[80ch] text-xs text-muted">Values go straight into the git-ignored env file in the repository and in every worktree the agents use. They are never shown again, never sent to the agents' instructions, and never committed.</p>}
      {needed.map((k) => <KeyCard key={k.name + k.file} repoId={repoId} k={k} reload={reload} />)}
      {set.length > 0 && (
        <details className="border border-line">
          <summary className="flex h-9 cursor-pointer items-center px-3 text-[11px] text-muted uppercase select-none hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">Keys you set ({set.length})</summary>
          <div className="grid gap-2 border-t border-line p-3">{set.map((k) => <KeyCard key={k.name + k.file} repoId={repoId} k={k} reload={reload} />)}</div>
        </details>
      )}
    </section>
  )
}

function DecisionCard({ repoId, d, reload }: { repoId: number; d: Decision; reload: () => void }) {
  const [text, setText] = useState("")
  const [dragging, setDragging] = useState(false)
  const { error, act } = useAct(reload)
  const att = useAttachments()
  const send = (answer: string, ask = false) => act(async () => { await post(`/api/repos/${repoId}/team/decisions/${encodeURIComponent(d.id)}`, { answer, ask, files: att.files.map((f) => f.id) }); setText(""); att.clear() })
  const ready = Boolean(text.trim()) || att.files.length > 0
  const waiting = d.thread?.at(-1)?.by === "owner"
  return (
    <div
      className={cn("grid gap-3 border bg-ember/5 p-4", dragging ? "border-flame" : "border-ember/60")}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true) } }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setDragging(false); void att.add(e.dataTransfer.files) } }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-ink">{d.question}</p>
        <span className="shrink-0 text-xs text-muted">{d.id} · {ago(d.asked)}</span>
      </div>
      {d.why && <p className="text-xs text-muted">{d.why}</p>}
      <Thread d={d} />
      {waiting && <p className="text-xs text-flame">The lead will reply here shortly.</p>}
      {d.options.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {d.options.map((o) => <Button key={o} size="sm" variant="secondary" onClick={() => void send(o)}>{o}</Button>)}
        </div>
      )}
      {att.files.length > 0 && <Files files={att.files} onRemove={att.remove} />}
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (ready) void send(text) }}>
        <div className="relative min-w-48 flex-1">
          <Input
            aria-label={`Answer or ask about ${d.id}`}
            placeholder="Your answer, or a question for the lead (paste or drop screenshots and files here)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void att.add(e.clipboardData.files) } }}
            style={{ paddingRight: 44 }}
          />
          <Paperclip busy={att.busy} onFiles={att.add} />
        </div>
        <Button type="submit" size="sm" variant="secondary" disabled={!ready || att.busy}>Answer</Button>
        <Button size="sm" variant="ghost" disabled={!ready || att.busy} onClick={() => void send(text, true)}>Ask the lead</Button>
      </form>
      <ErrorNote error={error ?? att.error} />
    </div>
  )
}

function AnsweredDecisions({ repoId, list, reload }: { repoId: number; list: Decision[]; reload: () => void }) {
  const { error, act } = useAct(reload)
  if (!list.length) return null
  return (
    <details className="border border-line">
      <summary className="flex h-9 cursor-pointer items-center px-3 text-[11px] text-muted uppercase select-none hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">Decisions you made ({list.length})</summary>
      <ul className="grid gap-3 border-t border-line p-3">
        {list.map((d) => (
          <li key={d.id} className="grid gap-1 border-b border-line pb-3 last:border-0">
            <span className="text-xs text-muted">{d.id} · {d.question}</span>
            <span className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm text-ink">{d.answer}</span><Button size="sm" variant="ghost" onClick={() => void act(() => post(`/api/repos/${repoId}/team/decisions/${encodeURIComponent(d.id)}`, { answer: "", reopen: true }))}>Change answer</Button></span>
            <Thread d={d} />
          </li>
        ))}
      </ul>
      <div className="px-3 pb-3"><ErrorNote error={error} /></div>
    </details>
  )
}

/** Why a task is stuck, in one plain sentence. */
function stuckReason(task: TeamTask): string {
  const last = [...task.verdicts].reverse().find((v) => !v.pass)
  if (!last) return "The verifier could not give a verdict."
  if (last.by === "gate" && /CONFLICT|conflict/.test(last.notes)) return "It could not be merged: it conflicts with work already on main."
  if (last.by === "gate") return "Forge's own checks refused to merge it."
  if (last.by === "runtime") return "Its agent stopped before finishing."
  const fails = task.verdicts.filter((v) => !v.pass && v.by === "verifier").length
  return `The verifier rejected it${fails > 1 ? ` ${fails} times` : ""}, each time for the problems below.`
}

const byLabel: Record<string, string> = { verifier: "verifier", gate: "forge's merge check", runtime: "agent run" }

/** What a task still waits for: dependencies followed to their replacements; done or dropped work holds nothing back. */
function waitsFor(team: TeamT, task: TeamTask): string[] {
  const target = (id: string) => {
    let t = team.tasks.find((x) => x.id === id)
    for (let i = 0; i < 20 && t?.replacedBy; i++) t = team.tasks.find((x) => x.id === t!.replacedBy) ?? t
    return t
  }
  return task.deps.map(target).filter((t): t is TeamTask => Boolean(t) && t!.status !== "done" && t!.status !== "cancelled").map((t) => t.id)
}

function TaskCard({ repoId, task, team, selected }: { repoId: number; task: TeamTask; team: TeamT; selected: boolean }) {
  const live = task.status === "verifying" && task.verifyJob ? team.jobs[task.verifyJob] : task.workerJob ? team.jobs[task.workerJob] : undefined
  const waits = task.status === "todo" ? waitsFor(team, task) : []
  const waiting = waits.length > 0
  return (
    <a href={href.repo(repoId, "team", task.id)} aria-current={selected ? "true" : undefined} className={cn("grid gap-1.5 border p-3 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame", selected ? "border-flame bg-surface-2" : "border-line bg-surface hover:bg-surface-2", task.status === "cancelled" && "opacity-50")}>
      <span className="flex items-center justify-between gap-2 text-[11px] text-muted">
        <span>{task.id}</span>
        <span className="flex gap-1">
          {task.kind === "setup" && <Badge>setup</Badge>}
          {task.status === "cancelled" ? <Badge>{task.replacedBy ? `→ ${task.replacedBy}` : "cancelled"}</Badge>
            : task.status === "done" ? (task.attempts > 0 && <Badge>{task.attempts + 1} tries</Badge>)
            : task.status === "blocked" ? <Badge tone={task.awaitingLead ? "neutral" : "danger"}>{team.maxAttempts}/{team.maxAttempts} tries used</Badge>
            : task.attempts > 0 && <Badge>try {task.attempts + 1} of {team.maxAttempts}</Badge>}
        </span>
      </span>
      <span className="text-sm leading-snug [overflow-wrap:anywhere]">{task.title}</span>
      {(task.status === "working" || task.status === "verifying") && live?.status === "running" && live.last && <span className="truncate text-xs text-muted">{live.last}</span>}
      {task.status === "verifying" && !task.verifyJob && <span className="text-xs text-muted">waiting for a verifier</span>}
      {task.status === "merging" && <span className="text-xs text-flame">forge is checking and merging</span>}
      {task.status === "review" && <span className="text-xs text-flame">passed: waits for your review</span>}
      {waiting && <span className="text-xs text-muted">waiting for {waits.join(", ")}</span>}
      {task.status === "blocked" && (task.awaitingLead ? <span className="text-xs text-flame">The lead is deciding what to do with it.</span> : <span className="text-xs text-danger">{stuckReason(task)}</span>)}
      {task.note && <span className="text-xs text-muted">{task.note}</span>}
    </a>
  )
}

function TaskDetail({ repoId, task, team, reload }: { repoId: number; task: TeamTask; team: TeamT; reload: () => void }) {
  const [note, setNote] = useState("")
  const { error, act } = useAct(reload)
  const action = (a: string) => act(() => post(`/api/repos/${repoId}/team/tasks/${encodeURIComponent(task.id)}`, { action: a, note }))
  return (
    <Card title={`${task.id} · ${task.title}`} action={<Badge tone={statusTone(task.status)}>{task.status}</Badge>}>
      {task.note && <p className="border-l-2 border-line-strong pl-3 text-sm text-muted">{task.note}{task.replacedBy && <> <a className="text-flame underline" href={href.repo(repoId, "team", task.replacedBy)}>Open {task.replacedBy}</a></>}</p>}
      {task.status === "blocked" && (
        <div className="grid gap-2 border border-danger/50 bg-danger/10 p-3">
          <span className="text-xs font-bold text-danger uppercase">Why it's stuck</span>
          <p className="text-sm text-ink">{stuckReason(task)} {task.awaitingLead ? "The lead is looking at it now and will replace it, cancel it, or leave it for you." : "The lead left it for you: try again with a note, or cancel it."}</p>
          {task.feedback && <div className="max-h-64 overflow-auto border-t border-danger/30 pt-2"><Markdown text={task.feedback} /></div>}
        </div>
      )}
      {task.description && <Markdown text={task.description} />}
      {task.acceptance.length > 0 && (
        <div className="grid gap-1">
          <span className="text-[11px] text-muted uppercase">Acceptance criteria</span>
          <ul className="grid list-[square] gap-1 pl-5 text-sm marker:text-line-strong">{task.acceptance.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      )}
      {task.deps.length > 0 && <p className="text-xs text-muted">Depends on {task.deps.join(", ")}</p>}
      {task.verdicts.length > 0 && (
        <div className="grid gap-2">
          <span className="text-[11px] text-muted uppercase">Verdicts</span>
          {[...task.verdicts].reverse().map((v, i) => (
            <details key={i} className="border border-line" open={i === 0 && !v.pass}>
              <summary className="flex min-h-9 cursor-pointer items-center gap-2 px-3 py-1 text-xs select-none hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">
                <Badge tone={v.pass ? "success" : "danger"}>{v.pass ? "pass" : "fail"}</Badge>
                <span>{v.attempt ? `try ${v.attempt} · ` : ""}{byLabel[v.by] ?? v.by}</span>
                <span className="text-muted">{ago(v.at)}</span>
              </summary>
              <div className="max-h-80 overflow-auto border-t border-line p-3"><Markdown text={v.notes || "(no notes)"} /></div>
            </details>
          ))}
        </div>
      )}
      {task.jobs.length > 0 && (
        <div className="grid gap-2">
          <span className="text-[11px] text-muted uppercase">Agents on this task</span>
          {[...task.jobs].reverse().map((id, i) => {
            const j = team.jobs[id]
            return (
              <details key={id} className="border border-line" open={i === 0 && j?.status === "running"}>
                <summary className="flex min-h-9 cursor-pointer items-center gap-2 px-3 py-1 text-xs select-none hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">
                  <Badge tone={j?.status === "running" ? "fire" : j?.status === "ok" ? "success" : "danger"}>{j?.status ?? "?"}</Badge>
                  <span className="min-w-0 truncate">{j?.kind === "verify-agent" ? "verifier" : "worker"} · {shortModel(j?.model)}</span>
                  <span className="text-muted">{j ? ago(j.started) : ""}</span>
                </summary>
                <div className="border-t border-line p-3"><JobLog id={id} height="h-[360px]" onDone={reload} /></div>
              </details>
            )
          })}
        </div>
      )}
      {(task.status === "blocked" || task.status === "todo" || (task.status === "cancelled" && !task.replacedBy)) && (
        <div className="grid gap-2 border-t border-line pt-4">
          {task.status !== "todo" && <Textarea label="Note for the worker (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What to do differently this time" />}
          <div className="flex flex-wrap gap-2">
            {task.status !== "todo" && <Button size="sm" variant="secondary" onClick={() => void action("retry")}>Try again</Button>}
            {task.status !== "cancelled" && <Button size="sm" variant="ghost" onClick={() => void action("cancel")}>Cancel task</Button>}
          </div>
          <p className="text-xs text-muted">{task.status !== "todo" ? `Try again gives it ${team.maxAttempts} new tries in the same worktree, with your note. ` : ""}{task.status !== "cancelled" ? "Cancel drops it; the lead plans around it." : ""}</p>
        </div>
      )}
      {task.status === "review" && task.workerJob && <p className="text-sm text-muted">Auto-merge is off: review it in <a className="text-flame underline" href={href.repo(repoId, "agents", task.workerJob)}>Agents</a>.</p>}
      <ErrorNote error={error} />
    </Card>
  )
}

function TeamSettings({ repoId, team, reload }: { repoId: number; team: TeamT; reload: () => void }) {
  const [models, setModels] = useState<Models | null>(null)
  const [brief, setBrief] = useState<string | null>(null)
  const { error, act } = useAct(reload)
  const changed = models !== null || (brief !== null && brief !== team.brief)
  return (
    <Card title="Team settings">
      <ModelFields stacked models={models ?? team.models} onChange={setModels} />
      <p className="text-xs text-muted">Switch models whenever you like. Agents running in a changed role stop and continue right away on the new model, in the same worktree with their work so far (same runtime: the same session; another runtime: a handoff of what they did). It does not cost the task a try.</p>
      <Textarea label="Brief" rows={6} value={brief ?? team.brief} onChange={(e) => setBrief(e.target.value)} hint="Changing it makes the lead re-plan." />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Agents at once" type="number" min={1} max={8} value={String(team.maxAgents)} onChange={(e) => void act(() => put(`/api/repos/${repoId}/team`, { maxAgents: Number(e.target.value) }))} />
        <div className="grid content-end pb-2">
          <Switch checked={team.autoMerge} onCheckedChange={(autoMerge) => void act(() => put(`/api/repos/${repoId}/team`, { autoMerge }))} label="Merge when the verifier and forge's gate pass" />
        </div>
      </div>
      <ErrorNote error={error} />
      <Button variant="secondary" size="sm" className="justify-self-start" disabled={!changed} onClick={() => void act(async () => { await put(`/api/repos/${repoId}/team`, { ...(models ? { models } : {}), ...(brief !== null ? { brief } : {}) }); setModels(null); setBrief(null) })}>Save</Button>
    </Card>
  )
}

export function Team({ repo, item, reload: reloadRepo }: RepoProps) {
  const data = usePoll(() => api<{ team: TeamT | null }>(`/api/repos/${repo.id}/team`), 3000, `team-${repo.id}`)
  const reload = () => { void data.reload(); reloadRepo() }
  const { error, act } = useAct(reload)
  const team = data.data?.team
  if (data.data && !team) return <TeamSetup repoId={repo.id} reload={reload} />
  if (!team) return <ErrorNote error={data.error} />
  const open = team.decisions.filter((d) => !d.answer)
  const selected = team.tasks.find((t) => t.id === item)
  const lead = team.leadJob ? team.jobs[team.leadJob] : undefined
  const [latest, ...older] = [...team.reports].reverse()
  const done = team.tasks.filter((t) => t.status === "done").length
  const waiting = team.running && (team.waitingFor ?? []).length > 0
  const state = waiting ? "waiting for you" : team.running ? "working" : team.done ? "done" : "paused"

  const fileHref = (path: string) => `/api/repos/${repo.id}/files/${path.split("/").map(encodeURIComponent).join("/")}`
  return (
    <FileLinks.Provider value={fileHref}>
    <div className="grid gap-6">
      <Card title="Team" action={<Badge tone={team.running ? "fire" : team.done ? "success" : "neutral"}>{state}</Badge>}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-muted">
            <span className="text-ink tabular-nums">{team.runningAgents}</span>/{team.maxAgents} agents working · <span className="text-ink tabular-nums">{done}</span> of {team.tasks.filter((t) => t.status !== "cancelled").length} tasks done · ${team.costUsd.toFixed(2)}{team.tokens > 0 ? ` · ${(team.tokens / 1000).toFixed(0)}k tokens` : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            {team.running ? (
              <Button variant="secondary" size="sm" onClick={() => void act(() => put(`/api/repos/${repo.id}/team`, { running: false }))}>Pause team</Button>
            ) : (
              <Button lit size="sm" onClick={() => void act(() => put(`/api/repos/${repo.id}/team`, { running: true }))}>{team.done ? "Keep improving" : "Start team"}</Button>
            )}
            <Button variant="ghost" size="sm" disabled={Boolean(team.leadJob) || team.reportRequested} onClick={() => void act(() => post(`/api/repos/${repo.id}/team/meeting`, {}))}>{team.reportRequested ? "Report requested…" : team.leadJob ? "The lead is writing…" : "Ask the lead for a report"}</Button>
          </div>
        </div>
        {waiting && <p role="status" className="border border-ember/60 bg-ember/10 px-3 py-2 text-sm text-ink">Waiting for you: the team has nothing it can build until you answer {team.waitingFor.join(", ")} below.</p>}
        {!team.running && team.pausedReason && <p role="status" className="border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger">Forge paused the team: {team.pausedReason}</p>}
        {lead?.status === "running" && <p className="truncate text-xs text-flame">Lead ({shortModel(lead.model)}) is planning{lead.last ? `: ${lead.last}` : "…"}</p>}
        <ErrorNote error={error} />
      </Card>

      {open.length > 0 && (
        <section className="grid gap-3">
          <h2 className="text-xs font-bold uppercase">Decisions for you <span className="font-normal text-flame">{open.length}</span></h2>
          {open.map((d) => <DecisionCard key={d.id} repoId={repo.id} d={d} reload={reload} />)}
        </section>
      )}
      <KeysPanel repoId={repo.id} keys={team.keys ?? []} reload={reload} />
      <AnsweredDecisions repoId={repo.id} list={team.decisions.filter((d) => d.answer)} reload={reload} />

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="grid min-w-0 content-start gap-6">
          <section className="grid gap-2" aria-label="Board">
            {team.tasks.length === 0 ? (
              <Empty>{lead?.status === "running" ? "The lead is reading the brief and planning the first tasks." : "No tasks yet. Start the team."}</Empty>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                {columns.map((c) => {
                  const list = team.tasks.filter((t) => c.statuses.includes(t.status))
                  return (
                    <div key={c.title} className="grid min-w-0 content-start gap-2">
                      <h3 className="flex h-8 items-center justify-between border-b border-line text-[11px] text-muted uppercase">{c.title}<span className="tabular-nums">{list.length}</span></h3>
                      {list.map((t) => <TaskCard key={t.id} repoId={repo.id} task={t} team={team} selected={t.id === item} />)}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
          {selected && <TaskDetail repoId={repo.id} task={selected} team={team} reload={reload} />}
        </div>

        <div className="grid min-w-0 content-start gap-6">
          <LeadChat repoId={repo.id} team={team} reload={reload} />
          <Card title="Lead's report" action={latest ? <span className="text-xs text-muted">{ago(latest.at)}</span> : undefined}>
            {latest ? <Markdown text={latest.text} /> : <p className="text-sm text-muted">The lead writes a report each time it plans.</p>}
            {older.length > 0 && (
              <details className="border border-line">
                <summary className="flex h-9 cursor-pointer items-center px-3 text-[11px] text-muted uppercase select-none hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">Earlier reports ({older.length})</summary>
                <div className="grid gap-4 border-t border-line p-3">
                  {older.map((r) => <div key={r.at} className="grid gap-1 border-b border-line pb-3 last:border-0"><span className="text-xs text-muted">{ago(r.at)}</span><Markdown text={r.text} /></div>)}
                </div>
              </details>
            )}
          </Card>
          <Card title="Activity">
            <ul className="grid max-h-96 gap-1.5 overflow-auto">
              {[...team.events].reverse().slice(0, 60).map((e, i) => (
                <li key={i} className="grid grid-cols-[64px_1fr] gap-2 text-xs">
                  <span className="text-muted">{ago(e.at)}</span>
                  <span className="[overflow-wrap:anywhere]">{e.text}</span>
                </li>
              ))}
            </ul>
          </Card>
          <TeamSettings repoId={repo.id} team={team} reload={reload} />
        </div>
      </div>
    </div>
    </FileLinks.Provider>
  )
}
