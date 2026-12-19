import type { HTMLAttributes } from "react"
import { cn } from "../cn"

const tones = {
  neutral: "border-line-strong/50 bg-surface-2 text-[#ccc]",
  fire: "border-flame/25 bg-[#301d10] text-flame",
  success: "border-success/20 bg-[#11271b] text-success",
  danger: "border-danger/20 bg-[#301818] text-danger",
  spark: "border-spark/20 bg-[#2a2211] text-spark",
  live: "relative overflow-hidden border-flame/25 bg-[#301d10] text-flame after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:animate-smolder after:bg-[repeating-linear-gradient(90deg,var(--color-ember)_0_3px,var(--color-flame)_3px_6px,transparent_6px_9px)] after:bg-size-[18px_3px]",
}

export type BadgeTone = keyof typeof tones

export function Badge({ tone = "neutral", className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={cn("inline-flex min-h-6 max-w-full shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-label [overflow-wrap:anywhere] before:size-1.5 before:shrink-0 before:rounded-[1px] before:bg-current", tones[tone], className)} {...props} />
}
