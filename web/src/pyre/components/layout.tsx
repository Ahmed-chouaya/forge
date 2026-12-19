import { Icon, type IconName } from "./icon"
import { MotionSwitch } from "./motion"
import { useState, type KeyboardEvent, type ReactNode } from "react"
import { Glyph, type GlyphState } from "./glyph"
import { Badge, type BadgeTone } from "./badge"
import { FireMark } from "./fire-mark"
import { cn } from "../cn"

// `fill`: the page is exactly one viewport tall and the main area is a flex column, so a screen that scrolls inside
// itself (a chat thread: `flex-1 min-h-0`) fits under any banner without a viewport calc.
export function AppShell({ brand = "Forge", location, sidebar, children, footer, fill }: { brand?: string; location: [string, string]; sidebar: ReactNode; children: ReactNode; footer?: ReactNode; fill?: boolean }) {
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  return (
    <div className={cn("grid grid-cols-1 content-start", !collapsed && "md:grid-cols-[244px_minmax(0,1fr)]",
      fill ? "h-dvh grid-rows-[auto_auto_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)]" : "min-h-screen md:grid-rows-[auto_1fr]")}>
      <header className="flex h-14 items-center gap-4 border-b border-line bg-[#101010] px-4 md:h-16 md:px-7">
        <a href="#/" className="mr-auto flex items-center gap-2 font-display uppercase md:hidden"><FireMark size={16} />{brand}</a>
        <button type="button" aria-expanded={!collapsed} aria-controls="pyre-sidebar" aria-label="Toggle sidebar" onClick={() => setCollapsed(!collapsed)} className="hidden size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink focus-visible:outline-flame md:grid">
          <Icon name="panel" />
        </button>
        <div className="mr-auto hidden min-w-0 items-center gap-3 border-l border-line pl-4 text-[13px] md:flex">
          <span className="truncate text-muted">{location[0]}</span>
          <Icon name="next" className="size-3 shrink-0 text-muted" />
          <span className="truncate">{location[1]}</span>
        </div>
        <MotionSwitch />
        <button type="button" aria-expanded={open} aria-controls="pyre-sidebar" onClick={() => setOpen(!open)} className="h-8 rounded-lg border border-line-strong bg-surface-2 px-3 text-label font-medium focus-visible:outline-2 focus-visible:outline-flame md:hidden">
          {open ? "Close" : "Menu"}
        </button>
      </header>
      <aside id="pyre-sidebar" onClick={(e) => { if ((e.target as HTMLElement).closest("a,button")) setOpen(false) }}
        className={cn("scrollbar-none flex-col gap-5 overflow-y-auto border-b border-line bg-[#131313] px-3 pb-4 max-md:max-h-[calc(100dvh-56px)] max-md:pt-4 md:sticky md:top-0 md:col-start-1 md:row-span-2 md:row-start-1 md:h-dvh md:border-r md:border-b-0",
          open ? "flex" : "hidden", collapsed ? "md:hidden" : "md:flex")}>
        <a href="#/" className="-mx-3 hidden h-16 shrink-0 items-center gap-2 border-b border-line px-6 font-display text-title uppercase focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame md:flex"><FireMark size={18} />{brand}</a>
        {sidebar}
      </aside>
      <div className={cn("flex min-w-0 flex-col", fill && "row-start-3 min-h-0 md:row-start-2")}>
        <main className={cn("min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8 xl:px-11", fill && "flex min-h-0 flex-col")}>{children}</main>
        {footer}
      </div>
    </div>
  )
}

export function SidebarSection({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  const Tag = label ? "nav" : "div"
  return (
    <Tag aria-label={label} className={cn("grid content-start gap-0.5", className)}>
      {label && <span className="px-3 pb-1.5 text-label text-muted">{label}</span>}
      {children}
    </Tag>
  )
}

export function SidebarLink({ href, active, glyph, icon, trailing, children }: { href: string; active?: boolean; glyph?: GlyphState; icon?: IconName; trailing?: ReactNode; children: ReactNode }) {
  return (
    <a
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-[38px] items-center gap-3 rounded-lg px-3 transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame",
        active ? "bg-[#2a2a2a] text-ink" : "text-[#ccc] hover:bg-surface-2 hover:text-ink",
      )}
    >
      {icon && <Icon name={icon} className={active ? "text-flame" : "text-muted"} />}
      {glyph && <Glyph state={glyph} />}
      <span className="min-w-0 grow truncate">{children}</span>
      {trailing}
    </a>
  )
}

export function KeyHints({ children }: { children: ReactNode }) {
  return <div className="hidden h-8 items-center gap-5 overflow-hidden border-t border-line bg-surface px-4 text-label whitespace-nowrap text-muted md:flex">{children}</div>
}

export function SplitView({ main, detail, detailLabel }: { main: ReactNode; detail?: ReactNode; detailLabel: string }) {
  return (
    <div className={cn("grid min-w-0 gap-6", detail ? "xl:grid-cols-[minmax(0,1fr)_400px]" : false)}>
      <div className="min-w-0">{main}</div>
      {detail && <aside aria-label={detailLabel} className="grid min-w-0 content-start gap-4 rounded-xl border border-line bg-surface p-4 xl:sticky xl:top-8 xl:max-h-[calc(100vh-4rem)] xl:overflow-auto">{detail}</aside>}
    </div>
  )
}

export type Stage = { name: string; glyph: GlyphState; lines: ReactNode[]; warn?: boolean }

export function Pipeline({ stages, label = "Pipeline" }: { stages: Stage[]; label?: string }) {
  return (
    <ol aria-label={label} tabIndex={0} className="scrollbar-none grid focus-visible:outline-2 focus-visible:outline-flame rounded-xl border bg-surface border-line md:auto-cols-[minmax(150px,1fr)] md:grid-flow-col md:overflow-x-auto">
      {stages.map((s, i) => (
        <li
          key={s.name}
          className={cn(
            "relative grid min-w-0 content-start gap-1.5 px-3.5 py-3 max-md:grid-cols-[96px_minmax(0,1fr)] max-md:items-center max-md:gap-x-3 max-md:py-2",
            i < stages.length - 1 && "border-line max-md:border-b md:border-r",
            s.warn && "bg-danger/5 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-danger)_55%,transparent)]",
          )}
        >
          <span className="flex items-center justify-between gap-2"><b className="font-bold">{s.name}</b><Glyph state={s.glyph} /></span>
          {s.lines.map((l, j) => <span key={j} className={cn("truncate text-label", s.warn ? "text-danger" : "text-muted", j > 0 && "max-md:hidden")}>{l}</span>)}
        </li>
      ))}
    </ol>
  )
}

export function TaskCard({ id, glyph, tag, tagTone, title, note, noteTone, selected, href }: { id: string; glyph?: GlyphState; tag?: string; tagTone?: BadgeTone; title: string; note?: string; noteTone?: "muted" | "flame" | "danger" | "spark"; selected?: boolean; href: string }) {
  const tones = { muted: "text-muted", flame: "text-flame", danger: "text-danger", spark: "text-spark" }
  return (
    <a
      href={href}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "grid gap-1.5 rounded-xl border p-3 transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame",
        selected ? "border-flame bg-surface-2" : glyph === "stuck" ? "border-danger/50 bg-surface hover:bg-surface-2" : "border-line bg-surface hover:bg-surface-2",
      )}
    >
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-label text-muted">
        <span className="flex items-center gap-1.5">{glyph && <Glyph state={glyph} />}{id}</span>
        {tag && <Badge tone={tagTone}>{tag}</Badge>}
      </span>
      <span className="leading-snug [overflow-wrap:anywhere]">{title}</span>
      {note && <span className={cn("text-label [overflow-wrap:anywhere]", tones[noteTone ?? "muted"])}>{note}</span>}
    </a>
  )
}

export type BoardColumn = { title: string; tone?: "danger"; children: ReactNode; count: number }

export function Board({ columns, done }: { columns: BoardColumn[]; done?: { count: number; href: string } }) {
  return (
    <section aria-label="Board" className="grid auto-cols-[minmax(120px,1fr)] grid-flow-col gap-3 overflow-x-auto">
      {columns.map((c) => (
        <div key={c.title} className="grid max-h-[max(320px,calc(100dvh-360px))] min-w-0 content-start gap-2 overflow-y-auto">
          <h3 className="sticky top-0 z-10 flex h-8 items-center justify-between border-b border-line bg-bg text-label font-medium"><span className={c.tone === "danger" ? "text-danger" : "text-muted"}>{c.title}</span><span className="text-muted tabular-nums">{c.count}</span></h3>
          {c.children}
        </div>
      ))}
      {done && (
        <a href={done.href} className="relative grid w-14 content-start justify-items-center gap-2.5 rounded-xl border border-dashed border-line-strong py-3 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-flame">
          <Glyph state="done" />
          <b className="text-success">{done.count}</b>{" "}
          <span className="text-label [writing-mode:vertical-rl]">Done</span>
          <span className="sr-only"> tasks: show them</span>
        </a>
      )}
    </section>
  )
}

export function Table({ columns, children, label }: { columns: { label: string; className?: string }[]; children: ReactNode; label: string }) {
  return (
    <div className="min-w-0 overflow-x-auto rounded-xl border border-line bg-surface">
      <table aria-label={label} className="w-full border-collapse">
        <thead><tr>{columns.map((c) => <th key={c.label} scope="col" className={cn("h-11 bg-bg/50 border-b border-line px-3 text-left text-label font-normal text-muted", c.className)}>{c.label}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function Tr({ onOpen, children }: { onOpen?: () => void; children: ReactNode }) {
  const key = (e: KeyboardEvent) => { if (onOpen && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onOpen() } }
  return (
    <tr tabIndex={onOpen ? 0 : undefined} onClick={onOpen} onKeyDown={key} className={cn("[&:last-child>td]:border-b-0", onOpen && "cursor-pointer transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame")}>
      {children}
    </tr>
  )
}

export function Td({ children, className }: { children: ReactNode; className?: string }) {
  return <td className={cn("border-b border-line px-3 py-3 align-middle", className)}>{children}</td>
}

export function ListRow({ glyph, title, meta, actions, href }: { glyph?: GlyphState; title: ReactNode; meta?: ReactNode; actions?: ReactNode; href?: string }) {
  const body = (
    <span className="grid min-w-0 gap-0.5">
      <span className="truncate text-title">{title}</span>
      {meta && <span className="truncate text-muted">{meta}</span>}
    </span>
  )
  return (
    <li className="grid grid-cols-[16px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2 border-b border-line px-4 py-3.5 last:border-b-0 sm:grid-cols-[16px_minmax(0,1fr)_auto]">
      <span>{glyph && <Glyph state={glyph} />}</span>
      {href ? <a href={href} className="min-w-0 hover:text-flame focus-visible:outline-2 focus-visible:outline-flame">{body}</a> : body}
      {actions && <span className="col-start-2 flex flex-wrap gap-2 sm:col-start-3">{actions}</span>}
    </li>
  )
}

export function List({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <ul aria-label={label} className={cn("rounded-xl border border-line bg-surface", className)}>{children}</ul>
}

export function ActionCard({ glyph, eyebrow, title, tag, tagTone, tone = "plain", label, children, actions }: { glyph?: GlyphState; eyebrow?: string; title: string; tag?: string; tagTone?: BadgeTone; tone?: "plain" | "spark" | "ember"; label?: string; children?: ReactNode; actions?: ReactNode }) {
  const tones = { plain: "border-line", spark: "border-spark/50", ember: "border-ember bg-ember/5" }
  return (
    <section aria-label={label ?? [eyebrow, title, tag].filter(Boolean).join(", ")} className={cn("grid max-w-160 gap-2.5 rounded-xl border bg-surface px-4 py-3.5", tones[tone])}>
      <div className="flex items-center gap-2.5">
        {glyph && <Glyph state={glyph} size="lg" />}
        <div className="grid min-w-0 grow">
          {eyebrow && <span className="text-label text-spark">{eyebrow}</span>}
          <b className="text-title font-bold">{title}</b>
        </div>
        {tag && <Badge tone={tagTone}>{tag}</Badge>}
      </div>
      {children}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </section>
  )
}

export function ChatMessage({ from, author, glyph, children }: { from: "you" | "agent"; author?: string; glyph?: GlyphState; children: ReactNode }) {
  if (from === "you") return <div className="max-w-[80%] justify-self-end rounded-2xl border border-line-strong bg-surface-2 px-3.5 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</div>
  return (
    <div className="grid gap-2.5">
      <span className="flex items-center gap-2 text-label text-spark">{glyph && <Glyph state={glyph} />}{author}</span>
      <div className="grid gap-2.5 [overflow-wrap:anywhere]">{children}</div>
    </div>
  )
}

export function ChatThread({ children, label }: { children: ReactNode; label: string }) {
  return <div role="log" aria-label={label} className="grid max-w-180 gap-5">{children}</div>
}
