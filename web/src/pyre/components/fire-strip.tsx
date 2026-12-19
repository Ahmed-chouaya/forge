import { FireCanvas } from "./fire-canvas"
import { cn } from "../cn"

/** Decorative doom fire along the bottom edge of a `relative` section. One per page, at most. */
export function FireStrip({ height = 96, lit = true, className }: { height?: number | string; lit?: boolean; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-x-0 bottom-0 [mask-image:linear-gradient(transparent,#000_65%)]", className)}
      style={{ height }}
    >
      <FireCanvas mode="flame" lit={lit} />
    </div>
  )
}

export function FireHero({ title, version, sub, children }: { title: string; version?: string; sub?: string; children?: React.ReactNode }) {
  return (
    <header className="pyre-hero relative isolate grid min-h-44 content-center overflow-hidden rounded-2xl border border-line bg-[#101010] px-6 md:min-h-60 md:px-11">
      <div className="absolute inset-y-0 right-0 -z-10 w-[70%] [mask-image:linear-gradient(90deg,transparent,#000_30%)]">
        <FireStrip height="100%" />
      </div>
      <span aria-hidden className="absolute top-4 right-5 text-title text-muted">+</span>
      <span aria-hidden className="absolute bottom-4 left-[41%] text-title text-muted">+</span>
      <h1 className={cn("flex font-[540] leading-[1.05] tracking-[-.06em]", version ? "text-[clamp(56px,5.7vw,92px)]" : "max-w-[8em] text-hero md:text-giant")}>
        {title}
        {version && <span className="mt-2 ml-4 self-start rounded-md border border-flame/25 bg-[#291a11] px-1.5 py-1 font-mono text-label font-normal tracking-normal text-flame md:mt-3">{version}</span>}
      </h1>
      {sub && <p className="mt-3 max-w-[76%] text-title text-balance tracking-tight text-[#ccc] sm:max-w-[54%] md:text-lg">{sub}</p>}
      {children}
    </header>
  )
}
