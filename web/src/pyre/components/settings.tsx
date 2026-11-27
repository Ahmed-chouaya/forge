import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { createSaveQueue } from "../save-queue"
import { cn } from "../cn"

export function SettingRow({ name, help, children, aside, className }: { name: ReactNode; help?: ReactNode; children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={cn("grid items-center gap-x-6 gap-y-2 border-b border-line px-4 py-3.5 last:border-b-0 min-[900px]:grid-cols-[240px_minmax(0,1fr)_auto]", className)}>
      <div className="grid gap-0.5">
        <span className="text-ink">{name}</span>
        {help && <span className="text-label text-muted">{help}</span>}
      </div>
      <div className="min-w-0">{children}</div>
      <div className="min-h-5 text-label min-[900px]:text-right">{aside}</div>
    </div>
  )
}

type Note = { error: string | null; at: number }

export function useSaveQueue() {
  const [notes, setNotes] = useState<Record<string, Note>>({})
  const [now, setNow] = useState(0)
  const failures = useRef<Record<string, (() => void) | undefined>>({})
  const queue = useRef<ReturnType<typeof createSaveQueue> | null>(null)
  queue.current ??= createSaveQueue((field, error) => {
    setNotes((n) => ({ ...n, [field]: { error, at: Date.now() } }))
    if (error) failures.current[field]?.()
  })
  const hasFresh = Object.values(notes).some((n) => !n.error && Date.now() - n.at < 2000)
  useEffect(() => {
    if (!hasFresh) return
    const t = setTimeout(() => setNow(Date.now()), 2000)
    return () => clearTimeout(t)
  }, [hasFresh, notes])
  const run = useCallback((field: string, task: () => Promise<unknown>, onError?: () => void) => {
    failures.current[field] = onError
    setNotes((n) => { const rest = { ...n }; delete rest[field]; return rest })
    return queue.current!(field, task)
  }, [])
  const note = (field: string): ReactNode => {
    const n = notes[field]
    if (!n) return null
    if (n.error) return <span role="alert" className="text-danger">{n.error}</span>
    return Math.max(now, Date.now()) - n.at < 2000 ? <span className="text-success">Saved</span> : null
  }
  return { run, note }
}
