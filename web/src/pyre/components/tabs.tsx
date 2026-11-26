import { cn } from "../cn"

/** A row of square tabs. Links (href) so each tab is addressable; the active one gets a flame underline. */
export function Tabs({ items, active, className }: { items: { id: string; label: string; href: string; count?: number }[]; active: string; className?: string }) {
  return (
    <nav className={cn("flex gap-0 overflow-x-auto border-b border-line", className)} aria-label="Sections">
      {items.map((t) => (
        <a
          key={t.id}
          href={t.href}
          aria-current={t.id === active ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex h-10 shrink-0 items-center gap-2 border-b-2 px-4 text-[13px] transition-colors duration-150",
            "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame",
            t.id === active ? "border-flame text-ink" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {t.label}
          {t.count ? <span className="border border-ember bg-ember/15 px-1 text-[11px] text-flame tabular-nums">{t.count}</span> : null}
        </a>
      ))}
    </nav>
  )
}
