import { useId, type SelectHTMLAttributes } from "react"
import { cn } from "../cn"

type Props = SelectHTMLAttributes<HTMLSelectElement> & { label?: string; hint?: string; options: { value: string; label: string }[] }

export function Select({ label, hint, options, id, className, ...props }: Props) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <div className={cn("grid gap-1.5", className)}>
      {label && <label htmlFor={fieldId} className="text-body text-ink">{label}</label>}
      <div className="relative">
        <select
          id={fieldId}
          aria-describedby={hint ? `${fieldId}-note` : undefined}
          className={cn(
            "h-10 w-full appearance-none rounded-lg border border-[#393939] bg-bg pr-8 pl-3 text-sm text-ink",
            "transition-colors hover:border-line-strong focus:border-flame focus:ring-2 focus:ring-flame/15 focus:outline-none disabled:opacity-40",
          )}
          {...props}
        >
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[10px] text-muted">▼</span>
      </div>
      {hint && <p id={`${fieldId}-note`} className="text-xs text-muted">{hint}</p>}
    </div>
  )
}
