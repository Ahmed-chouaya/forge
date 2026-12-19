import { Glyph } from "./glyph"
import { cn } from "../cn"

const DEFAULT_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,application/pdf,.txt,.md,.csv,.json,.log"

export function AttachButton({ onFiles, accept = DEFAULT_ACCEPT, disabled, label = "Attach files" }: { onFiles: (files: File[]) => void; accept?: string; disabled?: boolean; label?: string }) {
  return (
    <label
      title={label}
      className={cn(
        "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-surface text-muted transition-colors duration-150 hover:border-line-strong hover:text-ink focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-flame",
        disabled && "pointer-events-none opacity-40",
      )}
    >
      <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" strokeLinejoin="miter"><path d="M21 11.5 12.4 20.1a5.5 5.5 0 0 1-7.8-7.8l8.9-8.9a3.7 3.7 0 0 1 5.2 5.2l-8.9 8.9a1.8 1.8 0 0 1-2.6-2.6l8.3-8.3" /></svg>
      <span className="sr-only">{label}</span>
      <input type="file" multiple accept={accept} disabled={disabled} className="sr-only" onChange={(e) => { if (e.target.files) onFiles([...e.target.files]); e.target.value = "" }} />
    </label>
  )
}

const typeLabel = (name: string, mime?: string) => (mime === "application/pdf" || name.toLowerCase().endsWith(".pdf") ? "PDF" : (name.split(".").pop() ?? "FILE").toUpperCase().slice(0, 4))
const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

export function FileChip({ name, size, mime, state = "ready", error, thumbUrl, href, onRemove }: {
  name: string
  size: number
  mime?: string
  state?: "uploading" | "ready" | "error"
  error?: string
  thumbUrl?: string
  href?: string
  onRemove?: () => void
}) {
  const body = (
    <>
      <span className="relative flex w-10 shrink-0 items-center justify-center self-stretch overflow-hidden border-r border-line bg-bg text-label text-spark">
        {thumbUrl ? <img src={thumbUrl} alt="" className="absolute inset-0 size-full object-cover" /> : state === "uploading" ? <Glyph state="reading" /> : typeLabel(name, mime)}
      </span>
      <span className="grid min-w-0 px-2.5 py-1">
        <span className="truncate text-body text-ink">{name || "pasted image"}</span>
        <span className={cn("text-label", state === "error" ? "text-danger" : state === "uploading" ? "text-spark" : "text-muted")}>
          {state === "error" ? error : state === "uploading" ? "Uploading…" : sizeText(size)}
        </span>
      </span>
    </>
  )
  return (
    <span className={cn("inline-flex max-w-64 min-h-11 items-stretch rounded-lg overflow-hidden border bg-surface", state === "error" ? "border-danger/60" : "border-line")}>
      {href ? <a href={href} target="_blank" rel="noreferrer" title={name} className="flex min-w-0 items-stretch focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">{body}</a> : <span className="flex min-w-0 items-stretch">{body}</span>}
      {onRemove && (
        <button type="button" aria-label={`Remove ${name || "pasted image"}`} onClick={onRemove} className="w-7 shrink-0 border-l border-line text-muted hover:text-danger focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">×</button>
      )}
    </span>
  )
}
