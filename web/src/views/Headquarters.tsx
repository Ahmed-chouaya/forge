import { Badge, Button, Card, EmptyState, ErrorNote, List, ListRow, PageHeader } from "../pyre"
import type { Company, Repo } from "../api"
import { href } from "../hooks/useRoute"
import { Markdown } from "../ui/Markdown"
import { ago } from "../ui/format"
import { entries, nextRun, routinesOf, when } from "../ui/company"

// The company's home: the latest briefing, what waits for the owner, and the departments.
export function Headquarters({ company, error, repos, inboxCount, working }: { company: Company | null; error: string | null; repos: Repo[]; inboxCount: number; working: number }) {
  const state = [`${working} agent${working === 1 ? "" : "s"} working`, `${repos.length} project${repos.length === 1 ? "" : "s"}`, inboxCount ? `${inboxCount} ${inboxCount === 1 ? "thing needs" : "things need"} you` : "nothing needs you"].join(" · ")
  const b = company?.briefing
  return (
    <div className="grid max-w-5xl gap-6">
      <PageHeader title="Headquarters" sub={state} actions={inboxCount > 0 && <Button onClick={() => { location.hash = href.inbox }}>Open Needs you</Button>} />
      <ErrorNote error={error} />
      <Card title="Daily briefing" action={b && <a className="text-label text-flame hover:underline" href={href.chat(b.thread)}>Open the briefing chat</a>}>
        {b ? (
          <div className="grid gap-2">
            <span className="text-label text-muted">Written {ago(b.at)}</span>
            <Markdown text={b.text} />
          </div>
        ) : (
          <EmptyState>The first briefing comes at 07:00. Change the time on <a className="text-flame underline" href={href.dept("office")}>Office of the chief</a>.</EmptyState>
        )}
      </Card>
      <Card flush title="Departments">
        <List className="border-0" label="Departments">
          {entries(company).map((e) => {
            const list = routinesOf(company, e.id)
            const d = e.record
            const meta = d ? `${e.purpose} · ${list.length} routine${list.length === 1 ? "" : "s"}, next ${when(nextRun(list))}.` : e.purpose
            return (
              <ListRow
                key={e.id}
                href={href.dept(e.id)}
                glyph={d && !d.enabled ? "idle" : "done"}
                title={<span className="flex flex-wrap items-center gap-2">{e.name}{d ? <Badge tone={d.permission === "plan" ? "spark" : "neutral"}>{d.permission}</Badge> : <Badge>built in</Badge>}{d && !d.enabled && <Badge>off</Badge>}</span>}
                meta={meta}
              />
            )
          })}
        </List>
      </Card>
    </div>
  )
}
