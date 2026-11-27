import { useEffect, useState } from "react"
import { cn } from "../cn"

export type GlyphState = "thinking" | "reading" | "building" | "verifying" | "researching" | "waiting" | "stuck" | "done" | "idle" | "idea"

const FRAMES: Record<GlyphState, number[][]> = {
  thinking: [[0, 1, 4, 5], [1, 2, 5, 6], [5, 6, 9, 10], [4, 5, 8, 9]],
  reading: [[0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15]],
  building: [[12, 13, 14, 15], [8, 9, 10, 11, 12, 13, 14, 15], [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]],
  verifying: [[0, 2, 5, 7, 8, 10, 13, 15], [1, 3, 4, 6, 9, 11, 12, 14]],
  researching: [[5], [1, 4, 6, 9], [0, 2, 5, 8, 10], [1, 4, 6, 9]],
  waiting: [[5, 6, 9, 10]],
  stuck: [[0, 3, 5, 6, 9, 10, 12, 15]],
  done: [[3, 4, 6, 8, 9]],
  idle: [[5]],
  idea: [[1, 4, 5, 6, 9, 13]],
}

const COLOR: Record<GlyphState, string> = {
  thinking: "var(--color-flame)",
  reading: "var(--color-spark)",
  building: "var(--color-ember)",
  verifying: "var(--color-flame)",
  researching: "var(--color-spark)",
  waiting: "var(--color-spark)",
  stuck: "var(--color-danger)",
  done: "var(--color-success)",
  idle: "var(--color-line-strong)",
  idea: "var(--color-spark)",
}

const SPEED: Partial<Record<GlyphState, number>> = { thinking: 440, reading: 170, building: 240, verifying: 440, researching: 420 }
const FIRE = ["var(--color-ember)", "var(--color-flame)", "var(--color-spark)"]

export const glyphLabel: Record<GlyphState, string> = {
  thinking: "Thinking",
  reading: "Reading",
  building: "Building",
  verifying: "Verifying",
  researching: "Researching",
  waiting: "Waiting for you",
  stuck: "Stuck",
  done: "Done",
  idle: "Idle",
  idea: "Idea",
}

function useFrame(state: GlyphState) {
  const [frame, setFrame] = useState(0)
  const speed = SPEED[state]
  useEffect(() => {
    if (!speed || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const t = setInterval(() => setFrame((f) => f + 1), speed)
    return () => clearInterval(t)
  }, [speed])
  return frame
}

export function Glyph({ state, size = "sm", label, className }: { state: GlyphState; size?: "sm" | "lg"; label?: string; className?: string }) {
  const frame = useFrame(state)
  const frames = FRAMES[state]
  const on = frames[frame % frames.length] ?? []
  return (
    <span
      role="img"
      aria-label={label ?? glyphLabel[state]}
      className={cn("inline-grid shrink-0 gap-px", size === "lg" ? "auto-rows-[5px] grid-cols-[repeat(4,5px)]" : "auto-rows-[3px] grid-cols-[repeat(4,3px)]", className)}
    >
      {Array.from({ length: 16 }, (_, i) => (
        <i key={i} className="bg-[#1e1712]" style={on.includes(i) ? { background: state === "building" ? FIRE[(i + frame) % 3] : COLOR[state] } : undefined} />
      ))}
    </span>
  )
}
