import { desktop } from "../session"
import { useCallback, useEffect, useRef, useState } from "react"

export function usePoll<T>(load: () => Promise<T>, ms: number, key: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loadRef = useRef(load)
  loadRef.current = load
  const reload = useCallback(async () => {
    try {
      setData(await loadRef.current())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    setData(null)
    void reload()
    if (!ms) return
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" || (desktop && ["repos", "jobs", "schedules"].includes(key))) void reload()
    }, ms)
    return () => clearInterval(timer)
  }, [key, ms, reload])
  return { data, error, reload }
}
