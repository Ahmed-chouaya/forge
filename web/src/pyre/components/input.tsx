import { useId, type InputHTMLAttributes } from "react"
import { Icon, type IconName } from "./icon"
import { cn } from "../cn"

type Props = InputHTMLAttributes<HTMLInputElement> & { icon?: IconName; label?: string; hint?: string; error?: string }

export function Input({ icon, label, hint, error, id, className, ...props }: Props) {
  const auto = useId()
  const inputId = id ?? auto
  const noteId = `${inputId}-note`
  const note = error ?? hint
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      {label && <label htmlFor={inputId} className="text-body text-ink">{label}</label>}
      <div className="relative">
        {icon && <Icon name={icon} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />}
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          className={cn(
            "h-10 w-full rounded-lg border border-[#393939] bg-bg px-3 text-sm text-ink caret-flame placeholder:text-muted/60",
            icon && "pl-10",
            "transition-colors hover:border-line-strong focus:border-flame focus:ring-2 focus:ring-flame/15 focus:outline-none",
            "aria-invalid:border-danger disabled:opacity-40",
          )}
          {...props}
        />
      </div>
      {note && <p id={noteId} className={cn("text-xs", error ? "text-danger" : "text-muted")}>{note}</p>}
    </div>
  )
}
