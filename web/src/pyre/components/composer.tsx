import { useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from "react"
import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onSubmit"> & {
  label: string
  onSubmit: () => void
  tools?: ReactNode
  action?: ReactNode
  files?: ReactNode
  onFiles?: (files: File[]) => void
  busy?: boolean
}

export function Composer({ label, onSubmit, tools, action, files, onFiles, busy, className, onFocus, onBlur, onKeyDown, onPaste, rows = 2, ...props }: Props) {
  const [hot, setHot] = useState(false)
  const [drag, setDrag] = useState(false)
  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(e)
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (!busy) onSubmit()
    }
  }
  const paste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    onPaste?.(e)
    const pasted = [...e.clipboardData.files]
    if (onFiles && pasted.length) {
      if (!e.clipboardData.getData("text")) e.preventDefault()
      onFiles(pasted)
    }
  }
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files")
  const dropHandlers = onFiles ? {
    onDragOver: (e: DragEvent<HTMLDivElement>) => { if (hasFiles(e)) { e.preventDefault(); setDrag(true) } },
    onDragLeave: (e: DragEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false) },
    onDrop: (e: DragEvent<HTMLDivElement>) => { if (hasFiles(e)) { e.preventDefault(); setDrag(false); onFiles([...e.dataTransfer.files]) } },
  } : {}
  return (
    <div
      {...dropHandlers}
      className={cn(
        // min-w-0: in a grid or flex row the composer may shrink below its tools' full width, so Send never clips.
        "relative isolate min-w-0 rounded-2xl border bg-surface transition-colors duration-150 focus-within:z-30",
        drag ? "border-dashed border-spark" : hot ? "border-flame after:absolute after:inset-x-4 after:bottom-[-1px] after:z-10 after:h-[2px] after:animate-smolder after:bg-[repeating-linear-gradient(90deg,var(--color-ember)_0_6px,var(--color-flame)_6px_9px,var(--color-spark)_9px_12px)] after:bg-size-[24px_2px]" : "border-line-strong",
        className,
      )}
    >
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-9 overflow-hidden rounded-b-2xl opacity-55">
        <FireCanvas mode="flame" lit={hot} reach={0.9} />
      </div>
      {files && <div className="flex flex-wrap gap-2 px-2.5 pt-2.5">{files}</div>}
      {drag && <div className="absolute inset-0 bottom-12 rounded-t-2xl z-20 flex items-center justify-center bg-surface text-spark">Drop to attach: images, PDF, text files</div>}
      <textarea
        aria-label={label}
        rows={rows}
        onFocus={(e) => { setHot(true); onFocus?.(e) }}
        onBlur={(e) => { setHot(false); onBlur?.(e) }}
        onKeyDown={keyDown}
        onPaste={paste}
        className="block w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-title text-ink caret-flame placeholder:text-muted focus:outline-none"
        {...props}
      />
      <div className="flex items-center gap-2 px-2.5 pt-2 pb-2.5">
        <div className="flex min-w-0 grow items-center gap-2">{tools}</div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
    </div>
  )
}
