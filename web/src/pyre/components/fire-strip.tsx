import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

/** Decorative doom fire along the bottom edge of a `relative` section. One per page, at most. */
export function FireStrip({ height = 96, lit = true, className }: { height?: number; lit?: boolean; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-x-0 bottom-0 [mask-image:linear-gradient(transparent,#000_65%)]", className)}
      style={{ height }}
    >
      <FireCanvas mode="flame" lit={lit} />
    </div>
  )
}
