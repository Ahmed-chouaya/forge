import type { InputHTMLAttributes } from "react"
import { cn } from "../cn"

/** Square checkbox: 1px line edge, ember fill and a pixel tick when checked, flame focus ring. */
export function Checkbox({ className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return (
    <input
      type="checkbox"
      className={cn(
        "relative size-4 shrink-0 cursor-pointer appearance-none border border-line-strong bg-bg align-middle transition-colors duration-150",
        "hover:border-flame checked:border-ember checked:bg-ember",
        "checked:after:absolute checked:after:top-[1px] checked:after:left-[4px] checked:after:h-[8px] checked:after:w-[4px] checked:after:rotate-45 checked:after:border-r-2 checked:after:border-b-2 checked:after:border-white checked:after:content-['']",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame disabled:cursor-not-allowed disabled:opacity-30",
        className,
      )}
      {...props}
    />
  )
}
