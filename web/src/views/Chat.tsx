import { useState } from "react"
import { ActionCard, AttachButton, Button, ChatMessage, ChatThread, Composer, ErrorNote, Glyph, type BadgeTone, type GlyphState } from "../pyre"
import { api, post, put, type Chat, type ChatCard } from "../api"
import { usePoll } from "../hooks/usePoll"
import { href } from "../hooks/useRoute"
import { useScrollToEnd } from "../hooks/useScrollToEnd"
import { useAttachments } from "../hooks/useAttachments"
import { PendingChips, SentChips } from "../ui/AttachmentChips"
import { ModelPicker } from "../ui/ModelPicker"
import { Markdown } from "../ui/Markdown"
import { callTitle, proposalTitle } from "../ui/cardTitles"

export const ORCHESTRATOR = "Orchestrator"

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
  applied: { label: "Applied", tone: "success" },
  declined: { label: "Declined", tone: "neutral" },
  stale: { label: "Stale", tone: "neutral" },
}

const show = (v: unknown) => (v === undefined || v === null ? "(not set)" : typeof v === "string" ? v : JSON.stringify(v, null, 2))

function Proposal({ card, decide }: { card: ChatCard; decide: (card: ChatCard, decision: string) => void }) {
  const state = card.state ?? "open"
  const tag = proposalTag[state] ?? { label: state, tone: "neutral" as BadgeTone }
  return (
    <ActionCard glyph={state === "applied" ? "done" : "idea"} eyebrow="Proposed change: yours to decide" title={card.path ? proposalTitle(card.path, Object.keys(card.patch ?? {})) : card.title} tag={tag.label} tagTone={tag.tone} tone={state === "open" ? "spark" : "plain"}
      actions={state === "open" ? (
        <>
          <Button variant="secondary" size="sm" onClick={() => decide(card, "apply")}>Apply</Button>
          <Button variant="ghost" size="sm" onClick={() => decide(card, "decline")}>Decline</Button>
        </>
      ) : undefined}
    >
      {card.path && <code className="text-label text-muted [overflow-wrap:anywhere]">{card.path}</code>}
      {card.note && <p className="text-muted">{card.note}</p>}
      {Object.entries(card.patch ?? {}).map(([key, after]) => (
        <div key={key} className="grid gap-1">
          <span className="text-label">{key}</span>
          <pre className="overflow-x-auto border border-line px-2 py-1 text-muted whitespace-pre-wrap">{`- ${show(card.before?.[key])}`}</pre>
          <pre className={`overflow-x-auto border px-2 py-1 whitespace-pre-wrap ${state === "open" ? "border-spark/50" : "border-line"}`}>{`+ ${show(after)}`}</pre>
        </div>
      ))}
      {state === "stale" && <p className="text-muted">These settings changed after it was proposed, so it was not applied. Ask again if you still want it.</p>}
    </ActionCard>
  )
}

function Card({ card, act, decide }: { card: ChatCard; act: (card: ChatCard, action: string) => void; decide: (card: ChatCard, decision: string) => void }) {
  if (card.kind === "proposal") return <Proposal card={card} decide={decide} />
  if (card.kind === "delegate") {
    const log = card.repoId !== null && card.id ? <a className="text-flame hover:underline" href={href.repo(card.repoId, "runs", card.id)}>Open its log</a> : null
    return <ActionCard glyph="done" eyebrow={`Read-only helper in ${card.repoName}`} title={card.title} tag={card.state === "ok" ? "Done" : "Stopped"} tagTone={card.state === "ok" ? "success" : "neutral"}>{card.note && <p className="text-muted">{card.note}</p>}{log}</ActionCard>
  }
  if (card.kind === "refused" || card.kind === "action") {
    const raw = card.kind === "refused" ? card.title.replace(/^Refused: /, "") : card.title
    const plain = callTitle(raw, card.kind === "action")
    const title = plain === raw ? card.title : plain
    const call = plain !== raw && <code className="text-label text-muted [overflow-wrap:anywhere]">{raw}</code>
    if (card.kind === "action") return <ActionCard glyph="done" eyebrow="The orchestrator did" title={title} tag="Done" tagTone="success">{call}</ActionCard>
    return <ActionCard glyph="stuck" eyebrow="Forge refused the orchestrator" title={title} tag="Refused" tagTone="danger">{call}<p className="text-muted">{card.note}</p></ActionCard>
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
  const decide = (card: ChatCard, decision: string) => void run(() => post(`/api/proposals/${encodeURIComponent(card.id ?? "")}`, { decision }))
  if (chat.error && !c) return <ErrorNote error={chat.error} />
  return (
    <div className="mx-auto flex h-[calc(100vh-7rem)] max-w-180 flex-col gap-4 md:h-[calc(100vh-4rem)]">
      <h1 className="truncate font-bold">{c?.title ?? "…"}</h1>
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto pr-1">
        <ChatThread label={`Chat with the ${ORCHESTRATOR}`}>
          {(c?.messages ?? []).map((m, i) =>
            m.by === "owner" ? (
              <div key={i} className="grid justify-items-end gap-2">
                {m.text && <ChatMessage from="you">{m.text}</ChatMessage>}
                <SentChips files={m.files ?? []} />
              </div>
            ) : m.by === "forge" ? (
              <div key={i} className="grid gap-2.5">
                <p className="text-muted">{m.text}</p>
                {m.cards.map((card, j) => <Card key={j} card={card} act={act} decide={decide} />)}
              </div>
            ) : (
              <ChatMessage key={i} from="agent" author={m.by === "delegate" ? "Helper (read-only)" : ORCHESTRATOR} glyph="done">
                <Markdown text={m.text} />
                {m.cards.map((card, j) => <Card key={j} card={card} act={act} decide={decide} />)}
              </ChatMessage>
            ),
          )}
          {c?.busy && (
            <p role="status" className="flex items-center gap-2 text-label text-spark">
              <Glyph state="thinking" />
              <span className="truncate">{ORCHESTRATOR} is thinking{c.last ? `: ${c.last}` : ""}</span>
            </p>
          )}
        </ChatThread>
      </div>
      <ErrorNote error={error} />
      <Composer
        label={`Message the ${ORCHESTRATOR}`}
        placeholder="Ask, or drop an idea"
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
    <div className="mx-auto grid min-h-[60vh] max-w-180 content-center gap-6">
      <h1 className="font-display text-head uppercase md:text-giant">What are we building?</h1>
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
