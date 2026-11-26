import { useId, type InputHTMLAttributes } from "react"
import { cn } from "../cn"

type Props = InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string; error?: string }

export function Input({ label, hint, error, id, className, ...props }: Props) {
  const auto = useId()
  const inputId = id ?? auto
  const noteId = `${inputId}-note`
  const note = error ?? hint
  return (
    <div className={cn("grid gap-1.5", className)}>
      {label && <label htmlFor={inputId} className="text-[11px] text-muted uppercase">{label}</label>}
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        className={cn(
          "h-10 w-full border border-line bg-bg px-3 text-sm text-ink caret-flame placeholder:text-muted/60",
          "transition-colors hover:border-line-strong focus:border-flame focus:outline-none",
          "aria-invalid:border-danger disabled:opacity-40",
        )}
        {...props}
      />
      {note && <p id={noteId} className={cn("text-xs", error ? "text-danger" : "text-muted")}>{note}</p>}
    </div>
  )
}
