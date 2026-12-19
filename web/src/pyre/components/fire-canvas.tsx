import { useEffect, useRef, type CSSProperties } from "react"
import { startFire, type FireController, type FireMode } from "../fire"
import { useMotion } from "./motion"
import { cn } from "../cn"

/** A fire canvas that fills its positioned parent. The parent receives the hover/press events. */
export function FireCanvas({
  mode,
  lit = true,
  igniteOnHover,
  reach,
  className,
  style,
}: {
  mode: FireMode
  lit?: boolean
  igniteOnHover?: boolean
  reach?: number
  className?: string
  style?: CSSProperties
}) {
  const { moving } = useMotion()
  const ref = useRef<HTMLCanvasElement>(null)
  const ctrl = useRef<FireController | null>(null)

  // `lit` is read once at start; later changes go through setLit so the simulation keeps its state.
  useEffect(() => {
    const c = startFire(ref.current!, { mode, lit, igniteOnHover, reach, paused: !moving })
    ctrl.current = c
    return c.stop
  }, [mode, igniteOnHover, reach, moving])

  useEffect(() => ctrl.current?.setLit(lit), [lit])

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn("pointer-events-none absolute inset-0 h-full w-full [image-rendering:pixelated]", className)}
      style={style}
    />
  )
}
