import { useState, type ReactNode } from "react"
import { useSampleRun } from "../hooks/useSampleRun"
import { Activity, Effort, FireHero, Icon, type IconName, cn, ActionCard, AttachButton, Badge, Banner, Board, Bracket, Button, Card, ChatMessage, ChatThread, Checkbox, Collapsible, Composer, EmptyState, EvidenceCard, FileChip, ModelMenu, SettingRow, Timeline, FireMark, FireProgress, Flare, Glyph, Input, Kbd, Level, List, ListRow, Meter, Pipeline, Select, SplitView, Switch, Table, Tabs, TaskCard, Td, Tr, glyphLabel, useFlare, type GlyphState } from "../pyre"

const STATES: GlyphState[] = ["thinking", "reading", "building", "verifying", "researching", "waiting", "stuck", "done", "idle", "idea"]

const details = ["Read app-sidebar.tsx · 219 lines", "Read dropdown-menu.tsx · 257 lines", "Updated sidebar.tsx · 741 lines", "Updated settings.tsx · 38 lines", "Comparing implementations", "Review the proposed changes", "Build needs attention", "Verified settings.tsx · 8 checks", "Ready for work", "New backlog suggestion"]

function Sample({ title, icon, action, children }: { title: string; icon: IconName; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid min-h-46 grid-rows-[auto_1fr] gap-3 rounded-xl border border-line bg-surface p-5">
      <div className="flex h-6 items-center justify-between">
        <h3 className="flex items-center gap-2 text-title font-medium"><Icon name={icon} className="text-muted" />{title}</h3>
        {action}
      </div>
      <div className="grid content-center justify-items-center">{children}</div>
    </section>
  )
}

function Components() {
  const [layout, setLayout] = useState("grid")
  const [glyph, setGlyph] = useState(0)
  const run = useSampleRun()
  const index = run.progress === 100 ? STATES.indexOf("done") : run.running ? STATES.indexOf("building") : glyph
  const cycle = (delta: number) => {
    run.reset()
    setGlyph((index + delta + STATES.length) % STATES.length)
  }
  return (
    <section className="grid gap-4" aria-label="Components">
      <div className="flex items-center justify-between">
        <h2 className="text-head font-[540]">Components</h2>
        <Tabs label="Component layout" variant="segmented" active={layout} onSelect={setLayout} items={[{ id: "grid", icon: "grid", label: "Grid" }, { id: "list", icon: "list", label: "List" }]} />
      </div>
      <div className={cn("grid gap-4", layout === "grid" ? "grid-cols-[repeat(auto-fit,minmax(min(100%,286px),1fr))]" : "sm:[&>section]:min-h-32 sm:[&>section]:grid-cols-[1fr_2fr] sm:[&>section]:grid-rows-1 sm:[&>section]:items-center")}>
        <Sample title="Buttons" icon="pointer">
          <div className="flex gap-2.5">
            <Button onClick={run.start} disabled={run.running}><Icon name="play" />Start run</Button>
            <Button variant="secondary" onClick={() => { run.reset(); setGlyph(0) }}>Reset</Button>
          </div>
        </Sample>
        <Sample title="Agent glyphs" icon="glyph" action={<div className="flex">
          <Button size="sm" variant="ghost" className="w-8" aria-label="Previous glyph" onClick={() => cycle(-1)}><Icon name="back" /></Button>
          <Button size="sm" variant="ghost" className="w-8" aria-label="Next glyph" onClick={() => cycle(1)}><Icon name="next" /></Button>
        </div>}>
          <Activity state={STATES[index]!} detail={details[index]} />
        </Sample>
        <Sample title="Progress" icon="progress">
          <FireProgress className="w-full" value={run.progress / 100} label={run.running ? "Building" : run.progress === 100 ? "Checks passed" : "Verifying changes"} />
        </Sample>
        <Sample title="Inputs" icon="input">
          <Input icon="branch" label="Branch name" defaultValue="main" className="w-full" />
        </Sample>
        <Sample title="Status badges" icon="tag">
          <div className="flex max-w-72 flex-wrap justify-center gap-2">
            <Badge tone="fire">Running</Badge><Badge tone="spark">Needs you</Badge><Badge tone="success">Passed</Badge><Badge tone="danger">Failed</Badge><Badge>Idle</Badge>
          </div>
        </Sample>
        <Effort />
      </div>
    </section>
  )
}

function Demo({ title, when, children }: { title: string; when: string; children: ReactNode }) {
  return (
    <section className="grid overflow-hidden rounded-xl border border-line bg-surface" aria-label={title}>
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
  const [on, setOn] = useState(true)
  const [progress, setProgress] = useState(60)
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
    <div className="mx-auto grid max-w-6xl gap-8">
      <FireHero title="Pyre" version="v3.0" sub="The design system for Forge." />
      <Components />

      <section className="grid gap-4">
        <h2 className="text-head font-[540]">Colors</h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 xl:grid-cols-10">
          {["bg", "surface", "surface-2", "line", "muted", "ember", "flame", "spark", "success", "danger"].map((token) => (
            <div key={token} className="grid gap-2 font-mono text-label text-muted">
              <span className="h-14 rounded-lg border border-line" style={{ background: `var(--color-${token})` }} />{token}
            </div>
          ))}
        </div>
      </section>
      <section className="grid gap-4">
        <h2 className="text-head font-[540]">Typography</h2>
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface p-5">
          <span className="text-title">Geist · Interface</span><code>JetBrains Mono · Code</code><span className="font-display">Forge</span>
        </div>
      </section>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Demo title="Lit button" when="The one action that matters on a screen. Press it to see the spark burst.">
          <Button>Plan it</Button>
          <Button lit={false}>Waiting</Button>
        </Demo>
        <Demo title="Secondary and ghost" when="Secondary catches fire on hover or keyboard focus. Ghost never burns.">
          <Button variant="secondary">Research first</Button>
          <Button variant="ghost">Leave in backlog</Button>
        </Demo>
        <Demo title="All glyph states" when="Next to any agent, task or repo. Only working states move.">
          <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-x-2 gap-y-3">
            {STATES.map((s) => (
              <span key={s} className="grid justify-items-center gap-1.5">
                <Glyph state={s} size="lg" />
                <span className="text-center text-label text-muted">{glyphLabel[s]}</span>
              </span>
            ))}
          </div>
        </Demo>
        <Demo title="Progress states" when="Research, builds and verification runs.">
          <div className="grid w-full gap-3">
            <FireProgress value={progress / 100} label="Research" />
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setProgress((p) => Math.max(0, p - 20))}>Less</Button>
              <Button variant="ghost" size="sm" onClick={() => setProgress((p) => Math.min(100, p + 20))}>More</Button>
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
        <h2 className="text-label text-muted">Composer</h2>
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

      <h2 className="font-semibold text-head">Layout parts</h2>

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
        <h2 className="font-semibold text-title">Message box</h2>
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
          <h3 className="text-label text-muted">In a narrow panel</h3>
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
        <SettingRow name="Stop a silent agent" help="A value between steps keeps its exact number." aside={<span className="text-muted">{(stall * 3).toFixed(1)} min</span>}><Level label="Stop a silent agent" steps={6} value={stall} onChange={setStall} ends={["0 min", "15 min"]} valueText={`${(stall * 3).toFixed(1)} minutes`} /></SettingRow>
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
