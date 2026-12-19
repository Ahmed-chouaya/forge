import { useEffect, useState } from "react"

export function useSampleRun() {
  const [value, setValue] = useState<number | null>(null)
  const running = value !== null && value < 100
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setValue((p) => p === null ? null : Math.min(100, p + 8)), 200)
    return () => clearInterval(timer)
  }, [running])
  return { progress: value ?? 68, running, start: () => setValue(8), reset: () => setValue(null) }
}
