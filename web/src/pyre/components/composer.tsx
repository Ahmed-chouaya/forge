import { useState, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from "react"
import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onSubmit"> & {
  label: string
  onSubmit: () => void
  tools?: ReactNode
  action?: ReactNode
}

export function Composer({ label, onSubmit, tools, action, className, onFocus, onBlur, onKeyDown, rows = 2, ...props }: Props) {
  const [hot, setHot] = useState(false)
  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(e)
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      onSubmit()
    }
  }
  return (
    <div
      className={cn(
        "relative isolate border bg-surface transition-colors duration-150",
        hot ? "border-flame after:absolute after:inset-x-[-1px] after:bottom-[-1px] after:z-10 after:h-[2px] after:animate-smolder after:bg-[repeating-linear-gradient(90deg,var(--color-ember)_0_6px,var(--color-flame)_6px_9px,var(--color-spark)_9px_12px)] after:bg-size-[24px_2px]" : "border-line-strong",
        className,
      )}
    >
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-9 opacity-55">
        <FireCanvas mode="flame" lit={hot} reach={0.9} />
      </div>
      <textarea
        aria-label={label}
        rows={rows}
        onFocus={(e) => { setHot(true); onFocus?.(e) }}
        onBlur={(e) => { setHot(false); onBlur?.(e) }}
        onKeyDown={keyDown}
        className="block w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-title text-ink caret-flame placeholder:text-muted focus:outline-none"
        {...props}
      />
      <div className="flex items-center gap-2 px-2.5 pt-2 pb-2.5">
        {tools}
        <span className="grow" />
        {action}
      </div>
    </div>
  )
}
