import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

/** Progress bar filled with molten fire. `value` is 0..1. */
export function FireProgress({ value, label, className }: { value: number; label?: string; className?: string }) {
  const v = Math.min(1, Math.max(0, value))
  const pct = Math.round(v * 100)
  return (
    <div className={cn("grid gap-1.5", className)}>
      {label && (
        <div className="flex justify-between text-[11px] text-muted uppercase">
          <span>{label}</span>
          <span className="text-ink tabular-nums">{pct}%</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="relative h-3 overflow-hidden bg-line"
      >
        <FireCanvas mode="molten" style={{ clipPath: `inset(0 ${100 - pct}% 0 0)`, transition: "clip-path 380ms var(--ease-out-pixel)" }} />
      </div>
    </div>
  )
}
