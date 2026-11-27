import { useEffect, useRef, useState } from "react"
import { uploadFile, type Attachment } from "../api"
import { checkFile } from "../attach-check"

export type AttachmentItem = { key: string; name: string; size: number; mime: string; state: "uploading" | "ready" | "error"; error?: string; attachment?: Attachment; thumb?: string }

let counter = 0

export function useAttachments() {
  const [items, setItems] = useState<AttachmentItem[]>([])
  const live = useRef<AttachmentItem[]>([])
  live.current = items
  useEffect(() => () => live.current.forEach((i) => { if (i.thumb) URL.revokeObjectURL(i.thumb) }), [])

  const update = (key: string, patch: Partial<AttachmentItem>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  const add = async (list: FileList | File[]) => {
    const picked = [...list].map((file) => {
      const error = checkFile(file) ?? undefined
      const item: AttachmentItem = {
        key: `f${++counter}`,
        name: file.name || "pasted.png",
        size: file.size,
        mime: file.type,
        state: error ? "error" : "uploading",
        error,
        thumb: !error && file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
      }
      return { file, item }
    })
    if (!picked.length) return
    setItems((prev) => [...prev, ...picked.map((p) => p.item)])
    for (const { file, item } of picked) {
      if (item.error) continue
      try {
        update(item.key, { state: "ready", attachment: await uploadFile(file) })
      } catch (e) {
        update(item.key, { state: "error", error: `Not attached: ${e instanceof Error ? e.message : String(e)}` })
      }
    }
  }
  const revoke = (i: AttachmentItem) => { if (i.thumb) URL.revokeObjectURL(i.thumb) }
  const remove = (key: string) => setItems((list) => {
    list.filter((i) => i.key === key).forEach(revoke)
    return list.filter((i) => i.key !== key)
  })
  const clear = () => setItems((list) => { list.forEach(revoke); return [] })
  const ready = items.flatMap((i) => (i.state === "ready" && i.attachment ? [i.attachment] : []))
  return { items, ready, ids: ready.map((a) => a.id), busy: items.some((i) => i.state === "uploading"), add, remove, clear }
}
