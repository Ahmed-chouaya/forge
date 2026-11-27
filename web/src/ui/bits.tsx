import type { ReactNode } from "react"
import { Badge, cn } from "../pyre"

export { ago, pct, seconds } from "./format"
export { JobBadge, JobLog } from "./JobLog"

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

export const th = "h-9 border-b border-line px-3 text-left text-[11px] font-normal text-muted uppercase"
export const td = "border-b border-line px-3 py-2 align-top text-sm"
export const rowButton = "cursor-pointer transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame"

