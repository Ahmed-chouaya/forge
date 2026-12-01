import { useState, type ReactNode } from "react"
import { ActionCard, AttachButton, Badge, Banner, Board, Bracket, Button, Card, ChatMessage, ChatThread, Checkbox, Collapsible, Composer, EmptyState, EvidenceCard, FileChip, ModelMenu, SettingRow, Timeline, FireMark, FireProgress, Flare, Glyph, Input, Kbd, Level, List, ListRow, Meter, PageHeader, Pipeline, Select, SplitView, Switch, Table, Tabs, TaskCard, Td, Tr, glyphLabel, useFlare, type GlyphState } from "../pyre"

const STATES: GlyphState[] = ["thinking", "reading", "building", "verifying", "researching", "waiting", "stuck", "done", "idle", "idea"]

function Demo({ title, when, children }: { title: string; when: string; children: ReactNode }) {
  return (
    <section className="grid border border-line bg-surface" aria-label={title}>
      <div className="flex min-h-36 flex-wrap items-center justify-center gap-4 border-b border-line bg-bg p-5">{children}</div>
      <div className="grid gap-1 p-4">
        <h2 className="font-bold">{title}</h2>
        <p className="text-muted">{when}</p>
      </div>
    </section>
  )
}

export function PyreGallery() {
  const [text, setText] = useState("")
  const [sent, setSent] = useState<string[]>([])
  const [effort, setEffort] = useState(2)
  const [on, setOn] = useState(true)
  const [progress, setProgress] = useState(0.62)
  const done = useFlare()
  const [model, setModel] = useState("")
  const [seg, setSeg] = useState("all")
  const [stall, setStall] = useState(2.4)
  const models = [
    { ref: "claude:opus-5.5", runtime: "claude" as const, label: "opus 5.5" },
    { ref: "claude:sonnet-5.5", runtime: "claude" as const, label: "sonnet 5.5" },
    { ref: "claude:haiku-5.5", runtime: "claude" as const, label: "haiku 5.5" },
    { ref: "opencode:big-pickle", runtime: "opencode" as const, label: "big-pickle", free: true },
    { ref: "opencode:qwen3-coder-480b-a35b-instruct", runtime: "opencode" as const, label: "qwen3-coder-480b-a35b-instruct", free: true },
  ]
  const [narrowModel, setNarrowModel] = useState("opencode:qwen3-coder-480b-a35b-instruct")
  const send = () => {
    if (!text.trim()) return
    setSent((s) => [text.trim(), ...s].slice(0, 3))
    setText("")
  }
  return (
    <div className="grid max-w-6xl gap-8">
      <PageHeader title="Design system" sub="Every Pyre part, live. Fire means action, progress or live work. With reduced motion, each part holds one still frame." />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Demo title="Lit button" when="The one action that matters on a screen. Press it to see the spark burst.">
          <Button>Plan it</Button>
          <Button lit={false}>Waiting</Button>
        </Demo>
        <Demo title="Secondary and ghost" when="Secondary catches fire on hover or keyboard focus. Ghost never burns.">
          <Button variant="secondary">Research first</Button>
          <Button variant="ghost">Leave in backlog</Button>
        </Demo>
        <Demo title="Agent glyphs" when="Next to any agent, task or repo. Only working states move.">
          <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-x-2 gap-y-3">
            {STATES.map((s) => (
              <span key={s} className="grid justify-items-center gap-1.5">
                <Glyph state={s} size="lg" />
                <span className="text-center text-label text-muted">{glyphLabel[s]}</span>
              </span>
            ))}
          </div>
        </Demo>
        <Demo title="Molten progress" when="Research, builds and verification runs.">
          <div className="grid w-full gap-3">
            <FireProgress value={progress} label="Research" />
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setProgress((p) => Math.max(0, p - 0.2))}>Less</Button>
              <Button variant="ghost" size="sm" onClick={() => setProgress((p) => Math.min(1, p + 0.2))}>More</Button>
            </div>
          </div>
        </Demo>
        <Demo title="Tags" when="State words in sentence case. Live smolders while work runs.">
          <Badge tone="live">Working</Badge>
          <Badge tone="danger">3 of 3 used</Badge>
          <Badge tone="spark">Needs D14</Badge>
          <Badge tone="success">Merged</Badge>
          <Badge>Not planned</Badge>
        </Demo>
        <Demo title="Cool-down" when="Right after an action succeeds: flares, cools, settles to a line.">
          <div className="grid w-full gap-3">
            <Flare trigger={done.trigger} className="flex items-center gap-2 bg-surface px-3 py-2">
              <Glyph state="done" />
              <span>Added to the backlog</span>
            </Flare>
            <Button variant="ghost" size="sm" className="justify-self-start" onClick={done.flare}>Run it again</Button>
          </div>
        </Demo>
      </div>

      <section className="grid gap-3" aria-label="Composer">
        <h2 className="text-label text-muted uppercase">Composer</h2>
        <Composer
          label="Message the lead"
          placeholder="Ask the lead, or drop an idea"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onSubmit={send}
          tools={<Badge>All repos</Badge>}
          action={<Button size="sm" lit={Boolean(text.trim())} disabled={!text.trim()} onClick={send}>Send</Button>}
        />
        {sent.length > 0 && <ul className="grid gap-1 text-muted">{sent.map((m, i) => <li key={i}>Sent: {m}</li>)}</ul>}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Level">
          <Level label="Verifier effort" steps={6} value={effort} onChange={setEffort} recommended={2} ends={["Faster", "Smarter"]} valueText={["Low", "Medium", "High", "Extra", "Max", "Galaxy"][effort]} />
          <p className="text-muted">A level you choose: a cursor on notches, never a filled bar. Arrow keys move it.</p>
        </Card>
        <Card title="Brackets and meter">
          <div className="flex flex-wrap gap-4"><Bracket label="agents">2/2</Bracket><Bracket label="spent">$22.44</Bracket><Bracket label="stuck">2</Bracket></div>
          <div className="grid gap-1.5"><div className="flex justify-between"><span className="text-muted">Spent today</span><span>$73.80</span></div><Meter value={0.31} label="Spent today against the daily limit" /></div>
        </Card>
        <Card title="Banners">
          <Banner tone="waiting" title="Waiting for you">The team cannot continue until you answer D14.</Banner>
          <Banner tone="warning">This repository's forge setup is older than this version.</Banner>
          <Banner tone="danger">Forge paused the team: the provider rejected the key.</Banner>
        </Card>
        <Card title="Controls">
          <Input label="Folder" placeholder="~/Projects/my-app" hint="Any folder inside a git repository." />
          <Select label="Verify" options={[{ value: "changed", label: "Pages your changes touch" }, { value: "all", label: "Every feature" }]} />
          <Switch checked={on} onCheckedChange={setOn} label="Merge when the verifier and the gate pass" />
          <label className="flex items-center gap-2"><Checkbox defaultChecked /> Phone viewport</label>
        </Card>
      </div>

      <Tabs items={[{ id: "team", label: "Team", href: "#/pyre", count: 3 }, { id: "runs", label: "Runs", href: "#/pyre" }, { id: "quality", label: "Quality", href: "#/pyre" }]} active="team" />

      <div className="grid gap-4 md:grid-cols-2">
        <Collapsible summary="Done tasks" count={40}>
          <p className="text-muted">Collapsed by default so long lists never push the page down.</p>
        </Collapsible>
        <EmptyState action={<Button variant="secondary">Start a project</Button>}>No repositories yet. Start a project from a brief, or add a folder you already have.</EmptyState>
      </div>

      <h2 className="font-display text-head uppercase">Layout parts</h2>

      <Pipeline
        label="Team pipeline"
        stages={[
          { name: "Lead", glyph: "thinking", lines: ["Re-planning T57"] },
          { name: "Workers 2/2", glyph: "building", lines: ["T48 editing inbox.tsx", "T55 reading google.ts"] },
          { name: "Verifier", glyph: "stuck", lines: ["T54 on phone width", "T26 and T27 rejected 3 times"], warn: true },
          { name: "Gate", glyph: "idle", lines: ["Nothing waiting"] },
          { name: "main", glyph: "done", lines: ["40 merged", "Last one 6 min ago"] },
        ]}
      />

      <Board
        done={{ count: 40, href: "#/pyre" }}
        columns={[
          { title: "To do", count: 2, children: <><TaskCard href="#/pyre" id="T55" tag="try 2 of 3" title="Google sign-in button on sign-in and sign-up" /><TaskCard href="#/pyre" id="T57" title="Hold-to-talk voice capture" note="Starts after T56" /></> },
          { title: "Building", count: 1, children: <TaskCard href="#/pyre" id="T48" glyph="building" title="Complete and reschedule items from Inbox and Today" note="Editing app/(tabs)/inbox.tsx" /> },
          { title: "Checking", count: 1, children: <TaskCard href="#/pyre" id="T54" glyph="verifying" tag="try 3 of 3" title="Schedule shows the day plan and unplaced tasks" note="Verifier on desktop and phone" noteTone="flame" /> },
          { title: "Stuck", tone: "danger", count: 1, children: <TaskCard href="#/pyre" id="T26" glyph="stuck" tag="3 of 3 used" tagTone="danger" title="Capture sheet posts text and offers Undo" note="Covers the tab bar on phones" noteTone="danger" selected /> },
        ]}
      />

      <SplitView
        detailLabel="Selected run"
        main={
          <Table label="Runs" columns={[{ label: "Result" }, { label: "Kind" }, { label: "Summary" }, { label: "When", className: "max-md:hidden" }]}>
            <Tr onOpen={() => {}}><Td><Badge tone="success">pass</Badge></Td><Td>check</Td><Td>No new lint violations</Td><Td className="text-muted max-md:hidden">15 h ago</Td></Tr>
            <Tr onOpen={() => {}}><Td><Badge tone="danger">fail</Badge></Td><Td>verify</Td><Td>176 passed, 2 failed</Td><Td className="text-muted max-md:hidden">17 h ago</Td></Tr>
          </Table>
        }
        detail={<><b className="text-title font-bold">verify, 17 h ago</b><p className="text-muted">Details open beside the list, never far below it.</p></>}
      />

      <section aria-label="Message box parts" className="grid gap-4">
        <h2 className="font-display text-title uppercase">Message box</h2>
        <Composer
          label="Message box with files"
          placeholder="Ask about any project, or drop an idea"
          value=""
          onChange={() => {}}
          onSubmit={() => {}}
          onFiles={() => {}}
          busy
          files={<><FileChip name="capture-sheet.png" size={421000} /><FileChip name="notes.md" size={2100} state="uploading" /><FileChip name="build.zip" size={9000} state="error" error="Not attached: use images, PDF or text" onRemove={() => {}} /></>}
          tools={<><AttachButton onFiles={() => {}} /><ModelMenu value={model} onChange={setModel} models={models} defaultLabel="claude:sonnet-5.5" footer="Switching keeps the chat. The next reply uses the new model." /></>}
          action={<Button size="sm" lit={false}>Send</Button>}
        />
        <div className="grid max-w-80 gap-2">
          <h3 className="text-label text-muted uppercase">In a narrow panel</h3>
          <Composer
            label="Message box in a narrow panel"
            placeholder="Ask the lead"
            value=""
            onChange={() => {}}
            onSubmit={() => {}}
            tools={<><AttachButton onFiles={() => {}} /><ModelMenu value={narrowModel} onChange={setNarrowModel} models={models} /></>}
            action={<Button size="sm" lit={false}>Send</Button>}
          />
          <p className="text-muted">The model name shortens; Send always stays whole.</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Tabs variant="segmented" label="Show" items={[{ id: "all", label: "All runs" }, { id: "checks", label: "Checks" }, { id: "agent", label: "Agent tasks", count: 2 }]} active={seg} onSelect={setSeg} />
        </div>
      </section>

      <Card title="Settings rows" flush>
        <SettingRow name="Ratchet" help="New problems fail; recorded debt may only go down." aside={<span className="text-success">Saved</span>}><Switch label="Ratchet" labelHidden checked={on} onCheckedChange={setOn} /></SettingRow>
        <SettingRow name="Stop a silent agent" help="A value between steps keeps its exact number." aside={<span className="text-muted">7.2 min</span>}><Level label="Stop a silent agent" steps={6} value={stall} onChange={setStall} ends={["2 min", "30 min"]} valueText="7.2 minutes" /></SettingRow>
        <SettingRow name="Dev server" help="The command forge starts before browser checks." aside={<span role="alert" className="text-danger">The command failed to save</span>}><Input label="Dev server command" value="npm run dev" onChange={() => {}} /></SettingRow>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Timeline">
          <Timeline items={[{ tone: "work", text: "Worker built it" }, { tone: "fail", text: "Verifier rejected: sheet overlaps the tab bar on phones" }, { tone: "ok", text: "Verifier passed" }]} />
        </Card>
        <EvidenceCard title="creators-id-link-proposal" viewport="phone" ok={false} path="/creators/42" at="4.1 s" problems={["Sideways overflow: 412px wide page"]} onOpen={() => {}} />
      </div>

      <List label="Needs you">
        <ListRow glyph="waiting" title="Systms asks: re-check T26 and T27 on a device build?" meta="Blocks T27. The lead asked 4 minutes ago." actions={<><Button variant="ghost" size="sm">Open</Button><Button size="sm">Answer</Button></>} />
        <ListRow glyph="waiting" title="Systms needs 3 keys" meta="GOOGLE_WEB_CLIENT_SECRET, CALENDAR_TOKEN_KEY, CALENDAR_PROVIDER" actions={<Button variant="secondary" size="sm">Enter keys</Button>} />
      </List>

      <ChatThread label="Chat with the lead">
        <ChatMessage from="you">New idea for Systms: captures should work offline and sync later.</ChatMessage>
        <ChatMessage from="agent" author="Lead" glyph="done">
          <p>It touches the capture sheet, where T26 is stuck, so it waits in the backlog.</p>
          <ActionCard tone="spark" glyph="idea" eyebrow="Added to the Systms backlog" title="B14 Offline capture with sync later" tag="Not planned" actions={<><Button variant="secondary" size="sm">Plan it</Button><Button variant="secondary" size="sm">Research first</Button><Button variant="ghost" size="sm">Leave in backlog</Button></>}>
            <p className="text-muted">Touches the capture sheet and the inbox API. No code changes until you choose.</p>
          </ActionCard>
          <ActionCard glyph="done" eyebrow="Research done for Systms" title="B14 Offline capture with sync later" tag="Researched" tagTone="spark" />
        </ChatMessage>
        <ChatMessage from="agent" author="Chief of staff, 2 min ago" glyph="done">
          <p className="text-label text-muted">Started when the helpers finished: it can read but not act.</p>
          <ActionCard glyph="stuck" eyebrow="Forge refused the chief of staff" title="Message the Systms lead" tag="Refused 3 times" tagTone="danger">
            <p>Not done: the chief of staff can only act in a reply to your own message. Ask it again.</p>
            <span className="text-label text-muted">Forge said: writes need a turn the owner started</span>
          </ActionCard>
          <p>The helpers agree the capture sheet is the risk. I would message the lead next.</p>
        </ChatMessage>
        <ActionCard glyph="researching" eyebrow="Read-only helper in Systms" title="Helper: capture sheet tests" tag="Running" tagTone="live" />
      </ChatThread>
      <Banner tone="waiting" title="Stopped" action={<Button variant="secondary" size="sm">Start again</Button>}>No new agents, automations or merges until you start again. The stop cancelled 2 agents. It left 1 agent running: it finishes what it is doing, and its merge waits for Start again.</Banner>

      <footer className="flex flex-wrap items-center gap-5 border-t border-line pt-4 text-label text-muted">
        <span className="flex items-center gap-2"><FireMark size={14} /> Forge mark</span>
        <span><Kbd>↑↓</Kbd> move</span><span><Kbd>⏎</Kbd> open</span><span><Kbd>⌘K</Kbd> commands</span>
      </footer>
    </div>
  )
}
