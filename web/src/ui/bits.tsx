import type { ReactNode } from "react"
import { Badge, Button, cn } from "../pyre"
import { post, type Job } from "../api"
import { useJobLog } from "../hooks/useJobLog"

export const pct = (r: number | null | undefined) => (r === null || r === undefined ? "–" : `${Math.round(r * 100)}%`)

export function ago(at: string | number | null | undefined) {
  if (at === null || at === undefined) return ""
  const t = typeof at === "number" ? at * 1000 : Date.parse(at)
  const s = (Date.now() - t) / 1000
  if (s < 45) return "just now"
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

export const seconds = (ms: number) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60_000)} min`)

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="grid gap-1 border border-line bg-surface p-4">
      <span className="text-[11px] text-muted uppercase">{label}</span>
      <span className={cn("text-2xl font-bold tabular-nums", tone === "good" && "text-success", tone === "bad" && "text-danger")}>{value}</span>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </div>
  )
}

export function PageTitle({ eyebrow, title, children }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex min-w-0 flex-wrap items-end justify-between gap-4">
      <div className="grid min-w-0 gap-1">
        {eyebrow && <span className="truncate text-[11px] text-spark">{eyebrow}</span>}
        <h1 className="font-display text-2xl leading-[1.05] uppercase [overflow-wrap:anywhere] md:text-[32px]">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{children}</p>
}

export function ErrorNote({ error }: { error: string | null | undefined }) {
  if (!error) return null
  return <p role="alert" className="border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
}

export function RunBadge({ ok }: { ok: boolean }) {
  return <Badge tone={ok ? "success" : "danger"}>{ok ? "pass" : "fail"}</Badge>
}

export function JobBadge({ job }: { job: Pick<Job, "status" | "review"> }) {
  if (job.status === "running") return <Badge tone="fire">running</Badge>
  if (job.review === "approved") return <Badge tone="success">approved</Badge>
  if (job.review === "merged") return <Badge tone="success">merged</Badge>
  if (job.review === "merged by owner override") return <Badge tone="danger">owner merged</Badge>
  if (job.review === "discarded") return <Badge>discarded</Badge>
  if (job.review === "dismissed") return <Badge>dismissed</Badge>
  if (job.review === "sent back") return <Badge>sent back</Badge>
  if (job.status === "ok") return <Badge tone="success">done</Badge>
  if (job.status === "cancelled") return <Badge>cancelled</Badge>
  return <Badge tone="danger">failed</Badge>
}

export const th = "h-9 border-b border-line px-3 text-left text-[11px] font-normal text-muted uppercase"
export const td = "border-b border-line px-3 py-2 align-top text-sm"
export const rowButton = "cursor-pointer transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame"

export function JobLog({ id, onDone, height = "h-72" }: { id: string; onDone?: (job: Job) => void; height?: string }) {
  const { job, lines, box, onScroll } = useJobLog(id, onDone)
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {job && <JobBadge job={job} />}
          <span className="truncate text-sm">{job?.title ?? "…"}</span>
        </div>
        {job?.status === "running" && <Button size="sm" variant="ghost" onClick={() => void post(`/api/jobs/${encodeURIComponent(id)}/cancel`, {})}>Stop</Button>}
      </div>
      <pre ref={box} onScroll={onScroll} aria-live="polite" className={cn("min-w-0 overflow-auto border border-line bg-bg p-3 text-xs leading-relaxed whitespace-pre-wrap text-ink/90", height)}>
        {lines.join("\n") || "Starting…"}
      </pre>
    </div>
  )
}
