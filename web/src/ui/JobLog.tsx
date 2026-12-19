import { Badge, Button, cn } from "../pyre"
import { post, type Job } from "../api"
import { useJobLog } from "../hooks/useJobLog"

export function JobBadge({ job }: { job: Pick<Job, "status" | "review"> }) {
  if (job.status === "running") return <Badge tone="live">running</Badge>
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

export function JobLog({ id, onDone, height = "h-72" }: { id: string; onDone?: (job: Job) => void; height?: string }) {
  const { job, lines, box, onScroll } = useJobLog(id, onDone)
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {job && <JobBadge job={job} />}
          <span className="truncate">{job?.title ?? "…"}</span>
        </div>
        {job?.status === "running" && <Button size="sm" variant="ghost" onClick={() => void post(`/api/jobs/${encodeURIComponent(id)}/cancel`, {})}>Stop</Button>}
      </div>
      <pre ref={box} onScroll={onScroll} aria-live="polite" className={cn("min-w-0 overflow-auto rounded-lg border border-line bg-bg p-3 text-label leading-relaxed whitespace-pre-wrap text-ink/90 [overflow-wrap:anywhere]", height)}>
        {lines.join("\n") || "Starting…"}
      </pre>
    </div>
  )
}
