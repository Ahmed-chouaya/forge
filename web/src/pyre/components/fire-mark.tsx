import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

/** A small square of live fire, for logos, avatars and status dots. */
export function FireMark({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={cn("relative inline-block shrink-0 overflow-hidden bg-[#1c0a04]", className)} style={{ width: size, height: size }}>
      <FireCanvas mode="flame" reach={1.4} />
    </span>
  )
}
