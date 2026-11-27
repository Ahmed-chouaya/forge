import type { KeyboardEvent } from "react"
import { cn } from "../cn"

export function Level({
  label,
  steps,
  value,
  onChange,
  recommended,
  ends,
  valueText,
  disabled,
}: {
  label: string
  steps: number
  value: number
  onChange: (value: number) => void
  recommended?: number
  ends?: [string, string]
  valueText?: string
  disabled?: boolean
}) {
  const set = (v: number) => onChange(Math.min(steps - 1, Math.max(0, v)))
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
    if (step) { e.preventDefault(); set(value + step) }
    if (e.key === "Home") { e.preventDefault(); set(0) }
    if (e.key === "End") { e.preventDefault(); set(steps - 1) }
  }
  return (
    <div className={cn("grid w-full max-w-80 gap-1", disabled && "pointer-events-none opacity-40")}>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={steps}
        aria-valuenow={value + 1}
        aria-valuetext={valueText}
        aria-disabled={disabled}
        onKeyDown={key}
        className="flex h-8 items-end justify-between px-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame"
      >
        {Array.from({ length: steps }, (_, i) => (
          <button
            key={i}
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => set(i)}
            className="flex h-full w-4 items-end justify-center"
          >
            <span
              className={cn(
                "block transition-[height,background-color] duration-150",
                i === value ? "h-[22px] w-2.5 bg-flame shadow-[0_0_0_2px_var(--color-bg),0_0_0_3px_var(--color-flame)]" : i === recommended ? "h-4 w-0.5 bg-muted" : "h-2.5 w-0.5 bg-line-strong",
              )}
            />
          </button>
        ))}
      </div>
      {ends && <div className="flex justify-between text-label text-muted"><span>{ends[0]}</span><span>{ends[1]}</span></div>}
    </div>
  )
}
