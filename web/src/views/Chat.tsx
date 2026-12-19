import { useState } from "react"
import { FireHero, ActionCard, AttachButton, Button, ChatMessage, ChatThread, Collapsible, Composer, Dialog, ErrorNote, Glyph, type BadgeTone, type GlyphState } from "../pyre"
import { api, post, put, type Chat, type ChatCard } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { useScrollToEnd } from "../hooks/useScrollToEnd"
import { useAttachments } from "../hooks/useAttachments"
import { PendingChips, SentChips } from "../ui/AttachmentChips"
import { ModelPicker } from "../ui/ModelPicker"
import { Markdown } from "../ui/Markdown"
import { callTitle, changeLines, groupRefusals, helperBody, looserLines, proposalTitle, refusalText } from "../ui/cardTitles"
import { ago } from "../ui/format"

export const ORCHESTRATOR = "Chief of staff"
// The thread the daily briefing is written in: every turn there only reads.
export const BRIEFING = "briefing"
const READ_ONLY_NOTE = "This chat only reads. Start a new chat to act."

const SWITCH_NOTE = "Switching keeps the chat. The next reply uses the new model."

const ideaTag: Record<string, { label: string; tone: BadgeTone }> = {
  idea: { label: "Not planned", tone: "neutral" },
  researching: { label: "Researching", tone: "live" },
  researched: { label: "Researched", tone: "spark" },
  planned: { label: "Planned", tone: "success" },
  dropped: { label: "Dropped", tone: "neutral" },
}

const proposalTag: Record<string, { label: string; tone: BadgeTone }> = {
  open: { label: "Waiting for you", tone: "spark" },
  applying: { label: "Applying…", tone: "live" },
  applied: { label: "Applied", tone: "success" },
  declined: { label: "Declined", tone: "neutral" },
  stale: { label: "Stale", tone: "neutral" },
}

const show = (v: unknown) => (v === undefined || v === null ? "(not set)" : typeof v === "string" ? v : JSON.stringify(v, null, 2))

// A plain line with `code` in backticks.
function Plain({ text }: { text: string }) {
  return <>{text.split("`").map((part, i) => (i % 2 ? <code key={i} className="border border-line px-1 text-spark">{part}</code> : part))}</>
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

function Proposal({ card, reload }: { card: ChatCard; reload: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const state = card.state === "open" && card.stale ? "stale" : (card.state ?? "open")
  const tag = proposalTag[state] ?? { label: state, tone: "neutral" as BadgeTone }
  const patch = card.patch ?? {}
  const keys = Object.keys(patch)
  const before = card.before ?? {}
  const current = card.current
  const title = card.path ? proposalTitle(card.path, keys) : card.title
  const lines = keys.flatMap((k) => changeLines(k, before[k], patch[k]))
  const since = current ? keys.filter((k) => JSON.stringify(current[k]) !== JSON.stringify(before[k])).flatMap((k) => changeLines(k, before[k], current[k])) : []
  const looser = looserLines(patch, current ?? before)
  const what = `${title}: ${lines.join("; ").replaceAll("`", "")}`
  const decide = async (decision: string) => {
    setAsking(false)
    setBusy(true)
    setError(null)
    try {
      await post(`/api/proposals/${encodeURIComponent(card.id ?? "")}`, { decision })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
      await reload()
    }
  }
  const eyebrow = "Proposed change: yours to decide"
  return (
    <ActionCard
      glyph={state === "applied" ? "done" : state === "stale" ? "stuck" : "idea"}
      eyebrow={eyebrow}
      title={title}
      tag={tag.label}
      tagTone={tag.tone}
      tone={state === "open" ? "spark" : "plain"}
      label={`${eyebrow}, ${title}, ${tag.label}, ${lines.join("; ").replaceAll("`", "")}, ${card.id ?? ""}`}
      actions={card.state === "open" ? (
        <>
          {state === "open" && <Button variant="secondary" size="sm" disabled={busy} aria-label={`Apply: ${what}`} onClick={() => (looser.length ? setAsking(true) : void decide("apply"))}>Apply</Button>}
          <Button variant="ghost" size="sm" disabled={busy} aria-label={`Decline: ${what}`} onClick={() => void decide("decline")}>Decline</Button>
        </>
      ) : undefined}
    >
      {card.note && <p className="text-muted">{card.note}</p>}
      <ul className="grid gap-1">{lines.map((l, i) => <li key={i}><Plain text={l} /></li>)}</ul>
      {state === "stale" && (
        <div className="grid gap-1 text-muted">
          <p>{card.state === "stale" ? "Apply refused it: these settings changed after it was proposed." : "These settings changed after it was proposed, so Apply would refuse it."} Ask again if you still want it.</p>
          {since.map((l, i) => <p key={i}>Since then: <Plain text={l} /></p>)}
        </div>
      )}
      {/* A refused Apply turns the card stale, which says it in plain words. */}
      {state !== "stale" && <ErrorNote error={error} />}
      <Collapsible summary="Show the exact change">
        {card.path && <span className="text-label text-muted [overflow-wrap:anywhere]">{card.path}</span>}
        {keys.map((key) => (
          <div key={key} className="grid gap-1">
            <span className="text-label">{key}</span>
            <span className="text-label text-muted">When proposed</span>
            <pre className="rounded-lg border border-line px-2 py-1 text-muted whitespace-pre-wrap [overflow-wrap:anywhere]">{show(before[key])}</pre>
            {current && JSON.stringify(current[key]) !== JSON.stringify(before[key]) && (
              <>
                <span className="text-label text-muted">Now</span>
                <pre className="rounded-lg border border-line px-2 py-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{show(current[key])}</pre>
              </>
            )}
            <span className="text-label text-muted">Proposed</span>
            <pre className={`rounded-lg border px-2 py-1 whitespace-pre-wrap [overflow-wrap:anywhere] ${state === "open" ? "border-spark/50" : "border-line"}`}>{show(patch[key])}</pre>
          </div>
        ))}
      </Collapsible>
      <Dialog open={asking} onClose={() => setAsking(false)} title="This loosens the rules">
        <p>Applying this makes the rules agents work under looser:</p>
        <ul className="grid gap-1">{looser.map((l, i) => <li key={i}><Plain text={l} /></li>)}</ul>
        <p className="text-muted">Agents can never loosen these themselves. Apply it only if you mean to.</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void decide("apply")}>Apply anyway</Button>
          <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>Keep the rules</Button>
        </div>
      </Dialog>
    </ActionCard>
  )
}

// A read-only helper: running (from the chat's running helpers) or finished (its card on the result message).
export function HelperCard({ id, title, repoName, repoId, state, last }: { id?: string; title: string; repoName: string; repoId: number | null; state: string; last?: string | null }) {
  const running = state === "running"
  const log = repoId !== null && id ? <a className="text-flame hover:underline" href={href.repo(repoId, "runs", id)}>Open its log</a> : null
  return (
    <ActionCard glyph={running ? "researching" : state === "ok" ? "done" : "stuck"} eyebrow={`Read-only helper in ${repoName}`} title={title} tag={running ? "Running" : state === "ok" ? "Done" : "Stopped"} tagTone={running ? "live" : state === "ok" ? "success" : "neutral"}>
      {running && last && <p className="truncate text-muted">{last}</p>}
      {log}
    </ActionCard>
  )
}

function Card({ card, act, reload, times = 1 }: { card: ChatCard; act: (card: ChatCard, action: string) => void; reload: () => Promise<void>; times?: number }) {
  if (card.kind === "proposal") return <Proposal card={card} reload={reload} />
  if (card.kind === "delegate") return <HelperCard id={card.id} title={card.title} repoName={card.repoName} repoId={card.repoId} state={card.state ?? ""} />
  if (card.kind === "refused" || card.kind === "action") {
    const raw = card.kind === "refused" ? card.title.replace(/^Refused: /, "") : card.title
    const plain = callTitle(raw, card.kind === "action")
    const call = plain !== raw && <span className="text-label text-muted [overflow-wrap:anywhere]">{raw}</span>
    if (card.kind === "action") {
      const settings = card.repoId !== null && card.repoId !== undefined && card.repo ? <a className="text-flame hover:underline" href={href.repo(card.repoId, "settings")}>Open its settings</a> : null
      return <ActionCard glyph="done" eyebrow="The chief of staff did" title={plain} tag="Done" tagTone="success">{settings}{call}</ActionCard>
    }
    return (
      <ActionCard glyph="stuck" eyebrow="Forge refused the chief of staff" title={plain} tag={times > 1 ? `Refused ${times} times` : "Refused"} tagTone="danger">
        <p>{refusalText(card.note)}</p>
        <span className="text-label text-muted [overflow-wrap:anywhere]">Forge said: {card.note}</span>
        {call}
      </ActionCard>
    )
  }
  const tag = card.status ? ideaTag[card.status] : undefined
  const open = card.status === "idea" || card.status === "researched"
  const name = card.idea ? `${card.idea} ${card.title}` : card.title
  const team = card.repoId !== null ? <a className="text-flame hover:underline" href={href.repo(card.repoId, "team")}>Open the {card.repoName} team</a> : null
  const glyph: GlyphState = card.status === "researching" ? "researching" : card.status === "planned" ? "done" : card.kind === "idea" ? "idea" : "done"
  const eyebrow = {
    idea: `Added to the ${card.repoName} backlog`,
    research: `Research for ${card.repoName}`,
    researched: `Research done for ${card.repoName}`,
    plan: `Handed to the ${card.repoName} team`,
    lead: `Sent to the ${card.repoName} lead`,
    team: card.repoName,
  }[card.kind]
  return (
    <ActionCard
      glyph={glyph}
      eyebrow={eyebrow}
      title={name}
      tag={tag?.label}
      tagTone={tag?.tone}
      tone={open ? "spark" : "plain"}
      actions={open && card.repoId !== null ? (
        <>
          <Button variant="secondary" size="sm" onClick={() => act(card, "plan")}>Plan it</Button>
          {card.status === "idea" && <Button variant="secondary" size="sm" onClick={() => act(card, "research")}>Research first</Button>}
          <Button variant="ghost" size="sm" onClick={() => act(card, "drop")}>Drop it</Button>
        </>
      ) : undefined}
    >
      {card.kind === "lead" && card.note && <p className="text-muted">{card.note}</p>}
      {(card.kind === "plan" || card.status === "planned") && team}
    </ActionCard>
  )
}

function Thread({ id }: { id: string }) {
  const chat = usePoll(() => api<Chat>(`/api/chats/${encodeURIComponent(id)}`), 2000, `chat-${id}`)
  const att = useAttachments()
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const c = chat.data
  const box = useScrollToEnd<HTMLDivElement>(`${c?.messages.length ?? 0}-${c?.busy}`)
  const run = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
      await chat.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const [sending, setSending] = useState(false)
  const ready = (Boolean(text.trim()) || att.ids.length > 0) && !att.busy && !sending
  const send = () => {
    if (!ready) return
    setSending(true)
    void run(async () => {
      await post(`/api/chats/${encodeURIComponent(id)}/messages`, { text, files: att.ids })
      setText("")
      att.clear()
    }).finally(() => setSending(false))
  }
  const act = (card: ChatCard, action: string) => void run(() => post(`/api/chats/${encodeURIComponent(id)}/act`, { repo: card.repoId, idea: card.idea, action }))
  const reload = chat.reload
  const helpers = c?.helpers ?? []
  if (chat.error && !c) return <ErrorNote error={chat.error} />
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-180 flex-1 flex-col gap-4">
      <h1 className="truncate text-title font-medium">{c?.title ?? "…"}</h1>
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto pr-1">
        <ChatThread label={`Chat with the ${ORCHESTRATOR}`}>
          {(c?.messages ?? []).map((m, i) =>
            m.by === "owner" ? (
              <div key={i} className="grid justify-items-end gap-2">
                {m.text && <ChatMessage from="you">{m.text}</ChatMessage>}
                <SentChips files={m.files ?? []} />
              </div>
            ) : m.by === "routine" ? (
              <p key={i} className="text-muted">Routine: {m.text}</p>
            ) : m.by === "forge" ? (
              <div key={i} className="grid gap-2.5">
                <p className="text-muted">{m.text}</p>
                {m.cards.map((card, j) => <Card key={j} card={card} act={act} reload={reload} />)}
              </div>
            ) : (
              // Refusals come first, so the reply's words cannot hide them.
              <ChatMessage key={i} from="agent" author={`${m.by === "delegate" ? "Helper (read-only)" : ORCHESTRATOR}, ${ago(m.at)}`} glyph={m.by === "delegate" && m.cards[0]?.state !== "ok" ? "stuck" : "done"}>
                {m.helperTurn && id !== BRIEFING && <p className="text-label text-muted">Started when the helpers finished: it can read but not act.</p>}
                {groupRefusals(m.cards.filter((card) => card.kind === "refused")).map(({ card, times }, j) => <Card key={`r${j}`} card={card} times={times} act={act} reload={reload} />)}
                <Markdown text={m.by === "delegate" ? helperBody(m.text) : m.text} />
                {m.cards.filter((card) => card.kind !== "refused").map((card, j) => <Card key={j} card={card} act={act} reload={reload} />)}
              </ChatMessage>
            ),
          )}
          {helpers.map((h) => <HelperCard key={h.id} id={h.id} title={h.title} repoName={h.repoName} repoId={h.repoId} state="running" last={h.last} />)}
          {c?.busy && (
            <p role="status" className="flex items-center gap-2 text-label text-spark">
              <Glyph state={helpers.length && !c.last ? "researching" : "thinking"} />
              <span className="truncate">{helpers.length && !c.last ? `${helpers.length} ${helpers.length > 1 ? "helpers" : "helper"} running. The ${ORCHESTRATOR} reads their results when all are done.` : `${ORCHESTRATOR} is thinking${c.last ? `: ${c.last}` : ""}`}</span>
            </p>
          )}
        </ChatThread>
      </div>
      <ErrorNote error={error} />
      {id === BRIEFING && <p className="text-label text-muted">{READ_ONLY_NOTE} <a className="text-flame hover:underline" href={href.newChat}>New chat</a></p>}
      <Composer
        label={`Message the ${ORCHESTRATOR}`}
        placeholder={id === BRIEFING ? "Ask about the briefing" : "Ask, or drop an idea"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onSubmit={send}
        onFiles={(f) => void att.add(f)}
        busy={att.busy}
        files={<PendingChips att={att} />}
        tools={<><AttachButton onFiles={(f) => void att.add(f)} />{c && <ModelPicker value={c.model} onChange={(model) => void run(() => put(`/api/chats/${encodeURIComponent(id)}`, { model }))} footer={SWITCH_NOTE} />}</>}
        action={<Button size="sm" lit={ready} disabled={!ready} onClick={send}>Send</Button>}
      />
    </div>
  )
}

function NewChat({ inboxCount, working }: { inboxCount: number; working: number }) {
  const att = useAttachments()
  const [text, setText] = useState("")
  const [model, setModel] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ready = (Boolean(text.trim()) || att.ids.length > 0) && !att.busy && !busy
  const send = async () => {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const res = await post<{ id: string }>("/api/chats", { text, model, files: att.ids })
      location.hash = href.chat(res.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return (
    <div className="mx-auto grid min-h-[min(72vh,760px)] w-full max-w-200 content-center gap-5">
      <FireHero title="What are we building?" />
      <Composer
        label={`Message the ${ORCHESTRATOR}`}
        placeholder="Ask about any project, or drop an idea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onSubmit={() => void send()}
        onFiles={(f) => void att.add(f)}
        busy={att.busy}
        files={<PendingChips att={att} />}
        tools={<><AttachButton onFiles={(f) => void att.add(f)} /><ModelPicker value={model} onChange={setModel} /></>}
        action={<Button size="sm" lit={ready} disabled={!ready} onClick={() => void send()}>Send</Button>}
      />
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-muted">
        <a href={href.inbox} className="flex items-center gap-2 hover:text-ink"><Glyph state={inboxCount ? "waiting" : "idle"} /><span className={inboxCount ? "text-spark" : undefined}>{inboxCount ? `${inboxCount} ${inboxCount > 1 ? "things need" : "thing needs"} you` : "Nothing needs you"}</span></a>
        <span className="flex items-center gap-2"><Glyph state={working ? "building" : "idle"} />{working ? `${working} agent${working > 1 ? "s" : ""} working` : "No agents working"}</span>
      </div>
    </div>
  )
}

export function ChatHome({ id, inboxCount, working }: { id?: string; inboxCount: number; working: number }) {
  return id ? <Thread key={id} id={id} /> : <NewChat inboxCount={inboxCount} working={working} />
}
