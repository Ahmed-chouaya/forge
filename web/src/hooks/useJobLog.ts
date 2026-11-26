import { useEffect, useRef, useState } from "react"
import { api, type Job } from "../api"

export function useJobLog(id: string | null, onDone?: (job: Job) => void) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  const [job, setJob] = useState<Job | null>(null)
  const [lines, setLines] = useState<string[]>([])
  const box = useRef<HTMLPreElement>(null)
  const stick = useRef(true)
  useEffect(() => {
    setJob(null)
    setLines([])
    if (!id) return
    let count = 0
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      try {
        const next = await api<Job>(`/api/jobs/${encodeURIComponent(id)}?since=${count}`)
        if (stopped) return
        count += next.lines.length
        if (next.lines.length) setLines((prev) => [...prev, ...next.lines].slice(-5000))
        setJob(next)
        if (next.status !== "running") {
          doneRef.current?.(next)
          return
        }
      } catch {
        if (stopped) return
      }
      timer = setTimeout(tick, 1000)
    }
    void tick()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [id])
  useEffect(() => {
    if (box.current && stick.current) box.current.scrollTop = box.current.scrollHeight
  }, [lines])
  const onScroll = () => {
    const el = box.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
  }
  return { job, lines, box, onScroll }
}
