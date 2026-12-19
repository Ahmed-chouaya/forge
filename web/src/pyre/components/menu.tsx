import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react"
import { Badge } from "./badge"
import { cn } from "../cn"

export type MenuOption = { value: string; label: string; note?: string; disabled?: boolean; tag?: string }
export type MenuGroup = { label?: string; options: MenuOption[] }

export function Menu({ open, onClose, anchorRef, label, groups, value, onChange, filter, footer }: {
  open: boolean
  onClose: () => void
  anchorRef: RefObject<HTMLElement | null>
  label: string
  groups: MenuGroup[]
  value: string
  onChange: (value: string) => void
  filter?: boolean
  footer?: ReactNode
}) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState("")
  const [above, setAbove] = useState(false)
  const shown = groups
    .map((g) => ({ ...g, options: g.options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase())) }))
    .filter((g) => g.options.length)
  const flat = shown.flatMap((g) => g.options)
  const enabled = flat.filter((o) => !o.disabled)
  const [active, setActive] = useState(() => Math.max(0, enabled.findIndex((o) => o.value === value)))
  const current = enabled[Math.min(active, enabled.length - 1)]
  const optionId = (o: MenuOption) => `${id}-${flat.indexOf(o)}`

  const close = () => {
    setQuery("")
    onClose()
    anchorRef.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open) return
    const r = anchorRef.current?.getBoundingClientRect()
    setAbove(!!r && window.innerHeight - r.bottom < 320 && r.top > window.innerHeight - r.bottom)
    setQuery("")
    setActive(Math.max(0, groups.flatMap((g) => g.options).filter((o) => !o.disabled).findIndex((o) => o.value === value)))
    ;(filter ? field.current : list.current)?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !anchorRef.current?.contains(t)) { setQuery(""); onClose() }
    }
    document.addEventListener("pointerdown", down)
    return () => document.removeEventListener("pointerdown", down)
  }, [open, onClose, anchorRef])

  if (!open) return null

  const pick = (o: MenuOption | undefined) => {
    if (!o || o.disabled) return
    onChange(o.value)
    close()
  }
  const key = (e: KeyboardEvent) => {
    const n = enabled.length
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % Math.max(1, n)) }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + n) % Math.max(1, n)) }
    else if (e.key === "Home") { e.preventDefault(); setActive(0) }
    else if (e.key === "End") { e.preventDefault(); setActive(Math.max(0, n - 1)) }
    else if (e.key === "Enter") { e.preventDefault(); pick(current) }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close() }
  }
  const activeId = current ? optionId(current) : undefined

  return (
    <div ref={panel} className={cn("absolute left-0 z-50 grid rounded-xl w-72 text-body max-w-[calc(100vw-2rem)] border border-line-strong bg-surface shadow-[0_12px_32px_rgba(0,0,0,.6)]", above ? "bottom-full mb-1" : "top-full mt-1")}>
      {filter && (
        <div className="border-b border-line p-2">
          <input
            ref={field}
            role="combobox"
            aria-label={`Filter ${label.toLowerCase()}`}
            aria-controls={`${id}-list`}
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0) }}
            onKeyDown={key}
            placeholder={`Filter ${label.toLowerCase()}`}
            className="h-8 w-full rounded-lg border border-line bg-bg px-2.5 text-body text-ink placeholder:text-muted focus:border-flame focus:outline-none"
          />
        </div>
      )}
      <div
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label={label}
        tabIndex={filter ? -1 : 0}
        aria-activedescendant={filter ? undefined : activeId}
        onKeyDown={filter ? undefined : key}
        className="max-h-72 overflow-y-auto py-1 focus:outline-none"
      >
        {shown.map((g, gi) => (
          <div key={gi} role="group" aria-label={g.label}>
            {g.label && <div className="px-3 pt-2 pb-1 text-label text-muted">{g.label}</div>}
            {g.options.map((o) => {
              const selected = o.value === value
              const isActive = current === o
              return (
                <div
                  key={o.value}
                  id={optionId(o)}
                  role="option"
                  aria-selected={selected}
                  aria-disabled={o.disabled || undefined}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => pick(o)}
                  onPointerMove={() => { const i = enabled.indexOf(o); if (i >= 0) setActive(i) }}
                  className={cn(
                    "grid cursor-pointer grid-cols-[12px_minmax(0,1fr)_auto] items-center gap-x-2 mx-1 rounded-md px-2 py-1.5",
                    isActive && "bg-surface-2 outline-2 -outline-offset-2 outline-flame",
                    o.disabled && "cursor-default text-muted",
                  )}
                >
                  <span aria-hidden className={cn("size-1.5", selected && "bg-flame")} />
                  <span className="grid min-w-0">
                    <span className="truncate">{o.label}</span>
                    {o.note && <span className="truncate text-label text-muted">{o.note}</span>}
                  </span>
                  {o.tag && <Badge>{o.tag}</Badge>}
                </div>
              )
            })}
          </div>
        ))}
        {!flat.length && <div className="px-3 py-2 text-muted">Nothing matches.</div>}
      </div>
      {footer && <div className="border-t border-line px-3 py-2 text-label text-muted">{footer}</div>}
    </div>
  )
}
