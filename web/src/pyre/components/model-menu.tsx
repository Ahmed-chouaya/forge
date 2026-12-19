import { useRef, useState, type ReactNode } from "react"
import { Menu, type MenuGroup } from "./menu"
import { cn } from "../cn"

export type ModelChoice = { ref: string; runtime: "claude" | "opencode"; label: string; free?: boolean }

const RUNTIME = { claude: "Claude", opencode: "OpenCode" }
const GROUP = { claude: "Claude Code", opencode: "OpenCode" }

export function ModelMenu({ value, onChange, models, defaultLabel, allowDefault = true, label = "Model", footer, className }: {
  value: string
  onChange: (ref: string) => void
  models: ModelChoice[]
  defaultLabel?: string
  allowDefault?: boolean
  label?: string
  footer?: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const chosen = models.find((m) => m.ref === value)
  const runtimeOf = (ref: string) => (ref.startsWith("opencode:") ? "opencode" : "claude")
  const shown = value === "" && allowDefault
    ? { runtime: "", name: "Default model" }
    : chosen
      ? { runtime: RUNTIME[chosen.runtime], name: chosen.label }
      : { runtime: RUNTIME[runtimeOf(value)], name: value ? `${value.replace(/^\w+:/, "")} (not on this machine)` : "Pick a model" }
  const groups: MenuGroup[] = (["claude", "opencode"] as const)
    .map((rt) => ({
      label: GROUP[rt],
      options: [
        ...(rt === "claude" && allowDefault ? [{ value: "", label: "Default model", note: defaultLabel ? `From App settings: ${defaultLabel}` : "From App settings" }] : []),
        ...models.filter((m) => m.runtime === rt).map((m) => ({ value: m.ref, label: m.label, tag: m.free ? "free" : undefined })),
      ],
    }))
    .filter((g) => g.options.length)
  if (value && !chosen) groups.push({ label: "Saved", options: [{ value, label: value, note: "Not offered on this machine now", disabled: true }] })
  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${shown.runtime ? `${shown.runtime} ` : ""}${shown.name}`}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex h-8 max-w-64 min-w-0 items-center rounded-lg border bg-surface-2 text-body transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-flame",
          open ? "border-flame" : "border-line hover:border-line-strong",
        )}
      >
        {shown.runtime && <span className="shrink-0 border-r border-line px-2 text-label text-muted">{shown.runtime}</span>}{" "}
        <span className="min-w-0 truncate px-2 text-ink">{shown.name}</span>
        <span aria-hidden className="pr-2 text-label text-muted">▾</span>
      </button>
      <Menu open={open} onClose={() => setOpen(false)} anchorRef={trigger} label={label} groups={groups} value={value} onChange={onChange} filter footer={footer} />
    </span>
  )
}
