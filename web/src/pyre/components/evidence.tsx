import { Badge } from "./badge"
import { Button } from "./button"
import { Dialog } from "./dialog"
import { cn } from "../cn"

export type EvidenceView = { kind: "image" | "video"; url: string }

export function EvidenceCard({ title, viewport, ok, flaky, path, at, shotUrl, videoUrl, links = [], problems = [], warnings = [], emptyLabel, onOpen }: {
  title: string
  viewport: string
  ok: boolean
  flaky?: boolean
  path?: string
  at?: string
  shotUrl?: string | null
  videoUrl?: string | null
  links?: { label: string; url: string }[]
  problems?: string[]
  warnings?: string[]
  emptyLabel?: string
  onOpen: (view: EvidenceView) => void
}) {
  return (
    <article aria-label={`${title} on ${viewport}`} className={cn("grid content-start overflow-hidden rounded-xl border bg-surface", ok ? "border-line" : "border-danger/60")}>
      {shotUrl ? (
        <button type="button" onClick={() => onOpen({ kind: "image", url: shotUrl })} className="block border-b border-line bg-bg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-flame">
          <img src={shotUrl} alt={`Screenshot of ${title} (${viewport})`} loading="lazy" className="h-40 w-full object-cover object-top" />
        </button>
      ) : (
        <div className="grid h-40 place-items-center border-b border-line bg-bg text-label text-muted">{emptyLabel ?? viewport}: no image</div>
      )}
      <div className="grid gap-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-bold">{title} <span className="font-normal text-muted">{viewport}</span></span>
          <span className="flex gap-1">{flaky && <Badge>flaky</Badge>}<Badge tone={ok ? "success" : "danger"}>{ok ? "pass" : "fail"}</Badge></span>
        </div>
        {(path || at) && <span className="truncate text-label text-muted">{[path, at].filter(Boolean).join(", ")}</span>}
        {videoUrl && <Button size="sm" variant="ghost" onClick={() => onOpen({ kind: "video", url: videoUrl })}>Watch video</Button>}
        {links.length > 0 && (
          <ul className="flex flex-wrap gap-2 text-label">
            {links.map((l) => <li key={l.url}><a className="text-flame underline-offset-4 hover:underline" href={l.url} target="_blank" rel="noreferrer">{l.label}</a></li>)}
          </ul>
        )}
        {problems.length > 0 && <ul className="grid gap-1 text-label break-words text-danger">{problems.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        {warnings.length > 0 && <ul className="grid gap-1 text-label break-words text-muted">{warnings.slice(0, 3).map((x, i) => <li key={i}>{x}</li>)}</ul>}
      </div>
    </article>
  )
}

export function EvidenceViewer({ view, onClose }: { view: EvidenceView | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(view)} onClose={onClose} title={view?.kind === "video" ? "Video" : "Screenshot"} wide>
      {view && (view.kind === "image" ? <img src={view.url} alt="Full screenshot" className="mx-auto max-h-[calc(80vh-2rem)] max-w-full border border-line object-contain" /> : <video src={view.url} controls autoPlay className="mx-auto max-h-[calc(80vh-2rem)] max-w-full border border-line object-contain" />)}
    </Dialog>
  )
}
