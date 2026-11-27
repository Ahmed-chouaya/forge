import { useEffect, useRef } from "react"

export function useScrollToEnd<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null)
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight })
  }, [key])
  return ref
}
