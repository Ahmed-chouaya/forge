import { useMedia } from "../hooks/useMedia"
import { FileChip } from "../pyre"
import { uploadUrl, type Attachment } from "../api"
import type { useAttachments } from "../hooks/useAttachments"

export function PendingChips({ att }: { att: ReturnType<typeof useAttachments> }) {
  if (!att.items.length) return null
  return <>{att.items.map((i) => <FileChip key={i.key} name={i.name} size={i.size} mime={i.mime} state={i.state} error={i.error} thumbUrl={i.thumb} onRemove={() => att.remove(i.key)} />)}</>
}

export function SentChips({ files }: { files: Attachment[] }) {
  if (!files.length) return null
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {files.map((f) => <SentChip key={f.id} f={f} />)}
    </div>
  )
}

function SentChip({ f }: { f: Attachment }) {
  const thumb = useMedia(f.mime.startsWith("image/") ? uploadUrl(f) : undefined)
  return <FileChip name={f.name} size={f.size} mime={f.mime} href={uploadUrl(f)} thumbUrl={thumb} />
}
