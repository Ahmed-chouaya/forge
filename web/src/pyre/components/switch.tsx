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
          "relative h-5 w-10 shrink-0 border transition-colors duration-150",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame disabled:opacity-40",
          checked ? "border-ember bg-ember" : "border-line-strong bg-bg",
        )}
      >
        <span
          className={cn(
            "absolute top-1/2 left-0.5 size-3 -translate-y-1/2 transition-transform duration-150 ease-(--ease-out-pixel)",
            checked ? "translate-x-5 bg-white" : "bg-muted",
          )}
        />
      </button>
      {label && <label htmlFor={id} className={labelHidden ? "sr-only" : "text-sm text-ink"}>{label}</label>}
    </div>
  )
}
