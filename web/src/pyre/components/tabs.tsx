import { Icon, type IconName } from "./icon"
import { cn } from "../cn"

type Item = { id: string; label: string; icon?: IconName; href?: string; count?: number }

export function Tabs({ items, active, className, variant = "line", label = "Sections", onSelect }: {
  items: Item[]
  active: string
  className?: string
  variant?: "line" | "segmented"
  label?: string
  onSelect?: (id: string) => void
}) {
  const seg = variant === "segmented"
  return (
    <nav className={cn(seg ? "scrollbar-none inline-flex w-fit max-w-full overflow-x-auto gap-0.5 p-[3px] bg-bg rounded-lg border border-line" : "scrollbar-none flex gap-0 overflow-x-auto border-b border-line", className)} aria-label={label}>
      {items.map((t) => {
        const on = t.id === active
        const cls = cn(
          "inline-flex shrink-0 items-center gap-2 text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame",
          seg
            ? cn("h-8 rounded-md", t.icon ? "px-2" : "px-3", on ? "bg-[#2a2a2a] text-ink shadow-sm" : "text-muted hover:text-ink")
            : cn("-mb-px h-10 border-b-2 px-1.5 sm:px-4", on ? "border-flame text-ink" : "border-transparent text-muted hover:text-ink"),
        )
        const inner = (
          <>
            {t.icon ? <><Icon name={t.icon} /><span className="sr-only">{t.label}</span></> : t.label}
            {t.count ? <span className="rounded bg-surface-2 px-1.5 text-label text-flame tabular-nums">{t.count}</span> : null}
          </>
        )
        return onSelect
          ? <button key={t.id} type="button" aria-pressed={on} onClick={() => onSelect(t.id)} className={cls}>{inner}</button>
          : <a key={t.id} href={t.href} aria-current={on ? "page" : undefined} className={cls}>{inner}</a>
      })}
    </nav>
  )
}
