import { useId } from "react"
import { cn } from "../cn"

export function Switch({
  checked,
  onCheckedChange,
  label,
  labelHidden,
  disabled,
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  label?: string
  labelHidden?: boolean
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="inline-flex items-center gap-3">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "relative h-[18px] w-8 shrink-0 rounded-full transition-colors duration-150",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame disabled:opacity-40",
          checked ? "bg-[#fa7027]" : "bg-line-strong",
        )}
      >
        <span
          className={cn(
            "absolute top-1/2 left-[3px] size-3 rounded-full -translate-y-1/2 transition-transform duration-150 ease-(--ease-out-pixel)",
            checked ? "translate-x-3.5 bg-white" : "bg-muted",
          )}
        />
      </button>
      {label && <label htmlFor={id} className={labelHidden ? "sr-only" : "text-sm text-ink"}>{label}</label>}
    </div>
  )
}
