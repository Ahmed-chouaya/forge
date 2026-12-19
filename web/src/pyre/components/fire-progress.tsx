import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

export function FireProgress({ value, label, className }: { value: number; label?: string; className?: string }) {
  const v = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
  const pct = v === 1 ? 100 : Math.min(99, Math.round(v * 100))
  return (
    <div className={cn("grid gap-3.5", className)}>
      {label && (
        <div className="flex justify-between gap-2 text-[13px]">
          <span>{label}</span>
          <span className={cn("font-mono", v === 1 ? "text-success" : "text-flame")}>{pct}%</span>
        </div>
      )}
      <div role="progressbar" aria-label={label ?? "Progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        className="relative h-[15px] rounded-full bg-[#292929] shadow-[inset_0_1px_3px_#0008] [container-type:inline-size]">
        {v === 1 ? <div className="h-full rounded-full bg-success" /> : v > 0 && (
          <div className="pyre-fill" style={{ width: `${v * 100}%` }}>
            <span className="absolute inset-0 overflow-hidden rounded-[inherit]">
              <FireCanvas mode="flame" style={{ width: "100cqw" }} className="[mask-image:linear-gradient(transparent,#000_65%)]" />
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
