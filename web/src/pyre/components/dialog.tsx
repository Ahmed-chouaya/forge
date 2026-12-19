import { useRef, useLayoutEffect, type ReactNode } from "react"
import { cn } from "../cn"

/** Modal on the native <dialog>: Esc and the close button dismiss it; focus returns to the opener. */
export function Dialog({ open, onClose, title, children, className, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; className?: string; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose() }}
      className={cn("m-auto rounded-2xl shadow-2xl border border-line-strong bg-surface p-0 text-ink backdrop:bg-black/70", wide ? "w-[min(1100px,95vw)]" : "w-[min(560px,95vw)]", className)}
    >
      {open && (
        <>
          <div className="flex min-h-14 items-center justify-between gap-3 border-b border-line px-4">
            <h2 className="text-title font-semibold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="size-8 rounded-lg border border-line bg-surface-2 text-muted transition-colors hover:border-flame hover:text-flame focus-visible:outline-2 focus-visible:outline-flame">×</button>
          </div>
          <div className="grid max-h-[80vh] gap-4 overflow-auto p-5">{children}</div>
        </>
      )}
    </dialog>
  )
}
