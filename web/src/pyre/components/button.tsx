import type { ButtonHTMLAttributes, ReactNode } from "react"
import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary: molten fire CTA. secondary: solid dark, ignites on hover. ghost: solid dark, no fire. */
  variant?: "primary" | "secondary" | "ghost"
  size?: "sm" | "md" | "lg"
  /** primary only: fire on or out. Out = dark base, dimmed label (use while waiting or locked). */
  lit?: boolean
  /** Absolute layers above the fire, e.g. a spinner or success check. */
  overlay?: ReactNode
}

const sizes = {
  sm: "h-8 px-3 text-[11px] gap-1.5",
  md: "h-10 px-4 text-[13px] gap-2",
  lg: "h-12 px-6 text-base gap-2.5",
}

const variants = {
  primary: "bg-surface-2 text-white [text-shadow:0_1px_0_rgb(0_0_0/0.45)]",
  secondary: "bg-surface-2 text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:text-white [text-shadow:0_1px_0_rgb(0_0_0/0.45)]",
  ghost: "bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-flame hover:shadow-[inset_0_0_0_1px_var(--color-flame)]",
}

export function Button({ variant = "primary", size = "md", lit = true, overlay, type = "button", className, children, ...props }: Props) {
  return (
    <button
      type={type}
      className={cn(
        "relative isolate inline-flex shrink-0 items-center justify-center overflow-hidden whitespace-nowrap font-display uppercase select-none",
        "transition-[color,box-shadow,translate] duration-150 active:translate-y-px",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame",
        "disabled:pointer-events-none disabled:opacity-40",
        sizes[size],
        variants[variant],
        variant === "primary" && !lit && "text-white/40",
        className,
      )}
      {...props}
    >
      {variant === "primary" && <FireCanvas mode="molten" lit={lit && !props.disabled} className="-z-10" />}
      {variant === "secondary" && <FireCanvas mode="molten" lit={false} igniteOnHover className="-z-10" />}
      <span className="relative inline-flex items-center gap-[inherit]">{children}</span>
      {overlay}
    </button>
  )
}
