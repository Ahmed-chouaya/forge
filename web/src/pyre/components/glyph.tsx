import { useMotion } from "./motion"
import { useEffect, useState } from "react"
import { cn } from "../cn"

export type GlyphState = "thinking" | "reading" | "building" | "verifying" | "researching" | "waiting" | "stuck" | "done" | "idle" | "idea"

const FRAMES: Record<GlyphState, string[]> = {
  thinking: ["24578", "345678", "4678", "2578", "1258", "0125", "0123", "0367", "3678", "4578", "2458", "125", "0124", "013", "036", "367"],
  reading: ["13456", "0238", "0267", "0357", "1678", "2578", "1456", "0358"],
  building: ["1357", "1357", "012345678", "02468", "02468", "012345678"],
  verifying: ["036", "147", "258", "147"],
  researching: ["4", "13457", "1357", "01235678", "0268", "1357"],
  waiting: ["345"],
  stuck: ["02468"],
  done: [""],
  idle: ["4"],
  idea: ["013457"],
}

const colors: Record<GlyphState, string> = {
  thinking: "text-[#ffdaa9]",
  reading: "text-[#a5dfff] [animation-delay:-6s]",
  building: "text-[#ff9aa6] [animation-delay:-3s]",
  verifying: "text-[#9feaff] [animation-delay:-7s]",
  researching: "text-[#ffdaa9] [animation-delay:-1s]",
  waiting: "text-spark",
  stuck: "text-danger",
  done: "text-success",
  idle: "text-muted",
  idea: "text-spark",
}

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

export function Glyph({ state, size = "sm", label, className }: { state: GlyphState; size?: "sm" | "lg"; label?: string; className?: string }) {
  const { moving } = useMotion()
  const [frame, setFrame] = useState(0)
  const frames = FRAMES[state]
  const active = frames.length > 1
  useEffect(() => {
    if (!active || !moving) return
    const timer = setInterval(() => setFrame((f) => f + 1), 100)
    return () => clearInterval(timer)
  }, [active, moving])
  const on = frames[frame % frames.length]!
  return (
    <span role="img" aria-label={label ?? glyphLabel[state]}
      className={cn("inline-grid shrink-0 grid-cols-3 grid-rows-3", size === "lg" ? "size-[21px]" : "size-[15px]", colors[state], active && "pyre-glyph", className)}>
      {state === "done" ? (
        <svg className="col-span-full row-span-full" viewBox="0 0 5 5" fill="currentColor"><path d="M0 2h1v1h1V2h1V1h1V0h1v2H4v1H3v1H2v1H1V4H0Z" /></svg>
      ) : Array.from({ length: 9 }, (_, i) => (
        <i key={i} className={cn("bg-current", active && "transition-opacity duration-[115ms]", !on.includes(String(i)) && "opacity-10")} />
      ))}
    </span>
  )
}

export function Activity({ state, detail }: { state: GlyphState; detail: React.ReactNode }) {
  return (
    <div className="grid w-full justify-items-center before:h-[9px] before:w-full before:rounded-t-md before:bg-black">
      <div className="pyre-notch relative grid max-w-[calc(100%-22px)] justify-items-center gap-1 rounded-b-[19px] bg-black px-4 pt-1.5 pb-3 shadow-lg">
        <span className="max-w-full truncate text-[13px] text-muted">{detail}</span>
        <span className="flex items-center gap-2.5 text-title font-medium"><Glyph state={state} />{glyphLabel[state]}</span>
      </div>
    </div>
  )
}
