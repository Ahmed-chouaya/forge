import { useId, type TextareaHTMLAttributes } from "react"
import { cn } from "../cn"

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; hint?: string; error?: string }

export function Textarea({ label, hint, error, id, className, rows = 4, ...props }: Props) {
  const auto = useId()
  const fieldId = id ?? auto
  const noteId = `${fieldId}-note`
  const note = error ?? hint
  return (
    <div className={cn("grid gap-1.5", className)}>
      {label && <label htmlFor={fieldId} className="text-body text-ink">{label}</label>}
      <textarea
        id={fieldId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        className={cn(
          "w-full resize-y rounded-lg border border-[#393939] bg-bg px-3 py-2 text-sm text-ink caret-flame placeholder:text-muted/60",
          "transition-colors hover:border-line-strong focus:border-flame focus:ring-2 focus:ring-flame/15 focus:outline-none",
          "aria-invalid:border-danger disabled:opacity-40",
        )}
        {...props}
      />
      {note && <p id={noteId} className={cn("text-xs", error ? "text-danger" : "text-muted")}>{note}</p>}
    </div>
  )
}
