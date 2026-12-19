import { useEffect, useRef, useState } from "react"
import { apiFetch, directMedia } from "../session"

export function useMedia(path?: string | null) {
  const [value, setValue] = useState<{ path: string; url: string }>()
  useEffect(() => {
    if (!path || !directMedia) return
    const abort = new AbortController()
    let object = ""
    void apiFetch(path, { signal: abort.signal }).then(async res => {
      if (!res.ok || !/^(image\/(png|webp|gif|jpeg)|video\/(mp4|webm))\b/.test(res.headers.get("content-type") ?? "")) return
      const blob = await res.blob()
      if (abort.signal.aborted) return
      object = URL.createObjectURL(blob)
      setValue({ path, url: object })
    }).catch(() => {})
    return () => { abort.abort(); if (object) URL.revokeObjectURL(object) }
  }, [path])
  return directMedia ? value?.path === path ? value?.url : undefined : path ?? undefined
}

export function usePreview() {
  const [item, setItem] = useState<{ name: string; text?: string; image?: string; error?: string }>()
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    function preview(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest("a") : null
      if (!link || link.origin !== location.origin || !/^\/api\/(uploads\/|repos\/\d+\/(files|evidence)\/)/.test(link.pathname)) return
      event.preventDefault()
      request.current?.abort()
      request.current = new AbortController()
      const { signal } = request.current
      const name = link.title || link.textContent || "Preview"
      setItem({ name })
      void apiFetch(link.pathname, { signal }).then(async res => {
        if (!res.ok) throw Error("File unavailable")
        const type = res.headers.get("content-type") ?? ""
        if (/^image\/(png|webp|gif|jpeg)\b/.test(type)) return { image: URL.createObjectURL(await res.blob()) }
        if (/^(text\/|application\/json|image\/svg)/.test(type)) return { text: await res.text() }
        throw Error("Open this file in your browser using the private Forge link.")
      }).then(result => {
        if (signal.aborted && result.image) URL.revokeObjectURL(result.image)
        else if (!signal.aborted) setItem(previous => previous && { name, ...result })
      }).catch(error => { if (!signal.aborted) setItem({ name, error: error.message }) })
    }
    document.addEventListener("click", preview, true)
    return () => { request.current?.abort(); document.removeEventListener("click", preview, true) }
  }, [])
  useEffect(() => () => { if (item?.image) URL.revokeObjectURL(item.image) }, [item])
  return { item, close: () => {
    request.current?.abort()
    setItem(undefined)
  } }
}
