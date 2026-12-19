import { useEffect, useState, type ButtonHTMLAttributes, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react"
import { createPortal } from "react-dom"
import { useMotion } from "./motion"
import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>
  /** primary: molten fire CTA. secondary: solid dark, ignites on hover. ghost: solid dark, no fire. */
  variant?: "primary" | "secondary" | "ghost"
  size?: "sm" | "md" | "lg"
  /** primary only: fire on or out. Out = dark base, dimmed label (use while waiting or locked). */
  lit?: boolean
  /** Absolute layers above the fire, e.g. a spinner or success check. */
  overlay?: ReactNode
}

const sizes = {
  sm: "h-8 px-3 text-label gap-1.5",
  md: "h-10 px-4 text-body gap-2",
  lg: "h-12 px-6 text-title gap-2.5",
}

const variants = {
  primary: "bg-button text-white [text-shadow:0_1px_0_rgb(0_0_0/0.6),0_0_3px_rgb(0_0_0/0.5)]",
  secondary: "bg-button text-button-ink shadow-[inset_0_0_0_1px_var(--color-button-edge)] hover:text-white [text-shadow:0_1px_0_rgb(0_0_0/0.45)]",
  ghost: "bg-[#0e0b09] text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-flame hover:shadow-[inset_0_0_0_1px_var(--color-flame)]",
}

const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const a = (i / 10) * Math.PI * 2 + 0.3
  const d = 18 + ((i * 7) % 14)
  return { "--dx": `${Math.round(Math.cos(a) * d * 1.6)}px`, "--dy": `${Math.round(Math.sin(a) * d - 10)}px`, animationDelay: `${(i % 3) * 40}ms` }
})

function Sparks({ x, y, onDone }: { x: number; y: number; onDone: () => void }) {
  return createPortal(
    <span aria-hidden className="pointer-events-none fixed z-50" style={{ left: x, top: y }}>
      {SPARKS.map((s, i) => <i key={i} onAnimationEnd={i === 2 ? onDone : undefined} className="absolute size-[3px] animate-spark opacity-0" style={s as CSSProperties} />)}
    </span>,
    document.body,
  )
}

export function Button({ variant = "primary", size = "md", lit = true, overlay, type = "button", className, children, onClick, ...props }: Props) {
  const { moving } = useMotion()
  const [burst, setBurst] = useState<{ n: number; x: number; y: number } | null>(null)
  useEffect(() => { if (!moving) setBurst(null) }, [moving])
  const burning = variant === "primary" && lit && !props.disabled
  const click = (e: MouseEvent<HTMLButtonElement>) => {
    if (burning && moving) {
      const r = e.currentTarget.getBoundingClientRect()
      setBurst((b) => ({ n: (b?.n ?? 0) + 1, x: r.left + r.width / 2, y: r.top + r.height / 2 }))
    }
    onClick?.(e)
  }
  return (
    <button
      type={type}
      onClick={click}
      className={cn(
        "relative isolate inline-flex shrink-0 items-center justify-center overflow-hidden whitespace-nowrap rounded-lg font-medium select-none",
        "transition-[color,box-shadow,translate] duration-150 active:translate-y-px",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame",
        "disabled:pointer-events-none disabled:opacity-40",
        sizes[size],
        variants[variant],
        variant === "primary" && !lit && !props.disabled && "text-white/40",
        className,
      )}
      {...props}
    >
      {variant === "primary" && <FireCanvas mode="molten" lit={burning} className="-z-10" />}
      {variant === "secondary" && <FireCanvas mode="molten" lit={false} igniteOnHover className="-z-10" />}
      <span className="relative inline-flex items-center gap-[inherit]">{children}</span>
      {overlay}
      {burst && <Sparks key={burst.n} x={burst.x} y={burst.y} onDone={() => setBurst(null)} />}
    </button>
  )
}
