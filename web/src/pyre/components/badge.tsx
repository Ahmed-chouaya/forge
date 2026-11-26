import type { HTMLAttributes } from "react"
import { cn } from "../cn"

const tones = {
  neutral: "border-line-strong text-muted",
  fire: "border-ember bg-ember/15 text-flame",
  success: "border-success/50 text-success",
  danger: "border-danger/50 text-danger",
}

export function Badge({ tone = "neutral", className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof tones }) {
  return <span className={cn("inline-flex h-5 shrink-0 items-center border px-1.5 text-[11px] font-medium whitespace-nowrap uppercase", tones[tone], className)} {...props} />
}
