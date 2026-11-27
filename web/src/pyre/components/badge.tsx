import type { HTMLAttributes } from "react"
import { cn } from "../cn"

const tones = {
  neutral: "border-line-strong text-muted",
  fire: "border-ember bg-ember/15 text-flame",
  success: "border-success/50 text-success",
  danger: "border-danger/50 text-danger",
  spark: "border-spark/50 text-spark",
  live: "relative overflow-hidden border-ember bg-ember/10 text-flame after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:animate-smolder after:bg-[repeating-linear-gradient(90deg,var(--color-ember)_0_3px,var(--color-flame)_3px_6px,transparent_6px_9px)] after:bg-size-[18px_3px]",
}

export type BadgeTone = keyof typeof tones

export function Badge({ tone = "neutral", className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={cn("inline-flex h-5 shrink-0 items-center border px-1.5 text-label font-medium whitespace-nowrap", tones[tone], className)} {...props} />
}
