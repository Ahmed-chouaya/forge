import { useState, type ReactNode } from "react"
import { Badge, Banner, Bracket, Button, Card, Checkbox, Collapsible, Composer, EmptyState, FireMark, FireProgress, Flare, Glyph, Input, Kbd, Level, Meter, PageHeader, Select, Switch, Tabs, glyphLabel, useFlare, type GlyphState } from "../pyre"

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

      <footer className="flex flex-wrap items-center gap-5 border-t border-line pt-4 text-label text-muted">
        <span className="flex items-center gap-2"><FireMark size={14} /> Forge mark</span>
        <span><Kbd>↑↓</Kbd> move</span><span><Kbd>⏎</Kbd> open</span><span><Kbd>⌘K</Kbd> commands</span>
      </footer>
    </div>
  )
}
