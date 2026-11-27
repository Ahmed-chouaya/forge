import { useState, type HTMLAttributes, type ReactNode } from "react"
import { cn } from "../cn"

export function Meter({ value, label, className }: { value: number; label: string; className?: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className={cn("h-[3px] bg-line", className)}>
      <span className={cn("block h-full", pct >= 100 ? "bg-danger" : "bg-muted")} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Bracket({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 whitespace-nowrap text-muted before:text-line-strong before:content-['['] after:text-line-strong after:content-[']']", className)}>
      {label} <b className="font-bold text-ink">{children}</b>
    </span>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="border border-line-strong px-1.5 font-mono text-label text-ink">{children}</kbd>
}

export function PageHeader({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex min-w-0 flex-wrap items-end justify-between gap-4">
      <div className="grid min-w-0 gap-1.5">
        <h1 className="font-display text-head uppercase [overflow-wrap:anywhere] md:text-hero">{title}</h1>
        {sub && <p className="max-w-[68ch] text-title text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

const bannerTones = {
  info: "border-line-strong bg-surface text-ink",
  waiting: "border-ember/60 bg-ember/10 text-ink",
  warning: "border-spark/50 bg-spark/10 text-ink",
  danger: "border-danger/50 bg-danger/10 text-danger",
}

export function Banner({ tone = "info", title, children, action, className }: { tone?: keyof typeof bannerTones; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex flex-wrap items-center justify-between gap-3 border px-4 py-3", bannerTones[tone], className)}>
      <div className="grid min-w-0 gap-0.5">
        {title && <b className="font-bold">{title}</b>}
        {children && <span>{children}</span>}
      </div>
      {action}
    </div>
  )
}

export function ErrorNote({ error }: { error: string | null | undefined }) {
  if (!error) return null
  return <Banner tone="danger">{error}</Banner>
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-4 border border-dashed border-line px-4 py-10 text-center text-muted">
      <p className="max-w-[60ch]">{children}</p>
      {action}
    </div>
  )
}

export function Collapsible({ summary, count, defaultOpen, children, className }: { summary: ReactNode; count?: number; defaultOpen?: boolean; children: ReactNode; className?: string }) {
  return (
    <details open={defaultOpen} className={cn("group border border-line", className)}>
      <summary className="flex h-10 cursor-pointer list-none items-center gap-2 px-3 text-muted select-none hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="inline-block size-0 border-y-4 border-l-[6px] border-y-transparent border-l-current transition-transform duration-150 group-open:rotate-90" />
        <span className="grow">{summary}</span>
        {count !== undefined && <span className="tabular-nums">{count}</span>}
      </summary>
      <div className="grid gap-3 border-t border-line p-3">{children}</div>
    </details>
  )
}

export function Flare({ trigger, className, ...props }: HTMLAttributes<HTMLDivElement> & { trigger: string | number }) {
  return <div key={trigger} className={cn("border border-line shadow-[inset_3px_0_0_var(--color-line-strong)] animate-flare", className)} {...props} />
}

export function useFlare() {
  const [n, setN] = useState(0)
  return { trigger: n, flare: () => setN((x) => x + 1) }
}

export function Timeline({ items, label = "What happened" }: { items: { tone: "work" | "fail" | "ok"; text: ReactNode }[]; label?: string }) {
  const dot = { work: "bg-flame", fail: "bg-danger", ok: "bg-success" }
  return (
    <ol aria-label={label} className="grid border-l border-line-strong">
      {items.map((it, i) => (
        <li key={i} className="relative pb-2.5 pl-4 last:pb-0">
          <span aria-hidden className={cn("absolute top-1.5 -left-1 size-[7px]", dot[it.tone])} />
          {it.text}
        </li>
      ))}
    </ol>
  )
}

export function ChipSelect({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <span className="relative inline-flex">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 max-w-56 appearance-none truncate border border-line bg-surface pr-7 pl-2.5 text-body text-muted transition-colors hover:border-line-strong hover:text-ink focus:border-flame focus:outline-none"
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-label text-muted">▾</span>
    </span>
  )
}
