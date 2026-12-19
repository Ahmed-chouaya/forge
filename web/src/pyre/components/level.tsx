import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"
import { Icon } from "./icon"
import { useMotion } from "./motion"
import { nextStep } from "../steps"
import { cn } from "../cn"

export function Level({
  label,
  steps,
  value,
  onChange,
  recommended,
  ends,
  valueText,
  disabled,
}: {
  label: string
  steps: number
  value: number
  onChange: (value: number) => void
  recommended?: number
  ends?: [string, string]
  valueText?: string
  disabled?: boolean
}) {
  const set = (v: number) => onChange(Math.min(steps - 1, Math.max(0, v)))
  const key = (e: KeyboardEvent) => {
    const dir = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as const)[e.key as "ArrowRight"]
    if (dir) { e.preventDefault(); set(nextStep(value, steps, dir)) }
    if (e.key === "Home") { e.preventDefault(); set(0) }
    if (e.key === "End") { e.preventDefault(); set(steps - 1) }
  }
  return (
    <div className={cn("grid w-full max-w-80 gap-1", disabled && "pointer-events-none opacity-40")}>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={steps}
        aria-valuenow={Math.round((value + 1) * 100) / 100}
        aria-valuetext={valueText}
        aria-disabled={disabled}
        onKeyDown={key}
        className="relative flex h-8 items-center justify-between rounded-lg bg-surface-2 px-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame"
      >
        {!Number.isInteger(value) && <span aria-hidden className="absolute top-[5px] rounded-full h-[22px] w-0.5 bg-flame" style={{ left: `calc(11px + (100% - 24px) * ${value / Math.max(1, steps - 1)})` }} />}
        {Array.from({ length: steps }, (_, i) => (
          <span
            key={i}
            aria-hidden
            onClick={() => set(i)}
            className="flex h-full w-4 cursor-pointer items-center justify-center"
          >
            <span
              className={cn(
                "block rounded-full transition-[height,background-color] duration-150",
                i === value ? "size-4 bg-flame shadow-[0_0_10px_#ff873d66]" : i === recommended ? "h-4 w-0.5 bg-muted" : "size-1.5 bg-muted/60",
              )}
            />
          </span>
        ))}
      </div>
      {ends && <div className="flex justify-between text-label text-muted"><span>{ends[0]}</span><span>{ends[1]}</span></div>}
    </div>
  )
}

const efforts = ["Low", "Medium", "High", "Extra", "Max", "Galaxy"]

function Galaxy() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { moving } = useMotion()
  useEffect(() => {
    const stars = canvas.current!
    const ctx = stars.getContext("2d")
    if (!ctx) return
    let frame = 0
    const draw = () => {
      const w = stars.clientWidth - 16
      if (w <= 0) return
      if (stars.width !== stars.clientWidth * 2) stars.width = stars.clientWidth * 2
      ctx.setTransform(2, 0, 0, 2, 0, 0)
      ctx.clearRect(0, 0, w + 16, 116)
      let seed = 427
      const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
      const colors = ["#eb83d5", "#97cfff", "#a894ff", "#faebff", "#67ebff"]
      for (let x = 2; x < w - 18; x += 6) {
        const ratio = x / w
        for (let y = 44; y < 74; y += 6) {
          if (random() > .32 + .68 * ratio) continue
          ctx.fillStyle = colors[Math.floor(random() * colors.length)]!
          ctx.globalAlpha = Math.min(1, .19 + 1.12 * ratio * ratio) * (.7 + .3 * Math.cos(frame * .5 + random() * 12))
          ctx.fillRect(x, y, 4.5, 4.5)
        }
      }
      for (let i = 0; i < 90; i++) {
        const angle = i * 2.4, dist = 19 + random() ** 2 * (i % 7 ? 15 : 35), size = .6 + random() * 1.7
        ctx.fillStyle = colors[i % colors.length]!
        ctx.globalAlpha = (.5 + .5 * Math.sin(frame * .46 + i)) * (1 - dist / 70)
        ctx.fillRect(w - 16 + Math.cos(angle) * dist, 58 + Math.sin(angle) * dist, size, size)
      }
      frame++
    }
    const observer = new ResizeObserver(draw)
    observer.observe(stars)
    const timer = moving ? setInterval(draw, 100) : undefined
    return () => { observer.disconnect(); clearInterval(timer) }
  }, [moving])
  return <canvas aria-hidden ref={canvas} height={232} className="pointer-events-none absolute top-1/2 h-[116px] w-[calc(100%+16px)] -translate-y-1/2" />
}

export function Effort() {
  const [step, setStep] = useState(2)
  const [help, setHelp] = useState(false)
  const id = useId()
  const galaxy = step === efforts.length - 1
  const pos = `calc(16px + (100% - 32px) * ${step / (efforts.length - 1)})`
  return (
    <section aria-label="Verifier effort" className="relative grid content-center gap-5 rounded-xl border border-line bg-surface p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-title text-muted">Effort <span className={cn("ml-1", galaxy ? "text-[#98daff]" : "text-ink")}>{efforts[step]}</span></h3>
        <button type="button" aria-label="About effort" aria-expanded={help} onClick={() => setHelp(!help)} onBlur={() => setHelp(false)} onKeyDown={(e) => { if (e.key === "Escape") setHelp(false) }} className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2 focus-visible:outline-flame"><Icon name="help" /></button>
        {help && <p className="absolute top-12 right-4 z-10 max-w-[90%] rounded-lg border border-line-strong bg-surface-2 p-3 shadow-xl">Higher effort gives the agent more time to reason. Medium is recommended. This example only changes the preview.</p>}
      </div>
      <div className="grid gap-3 text-muted">
        <div className="flex justify-between"><span>Faster</span><span>Smarter</span></div>
        <div className="relative h-[30px] rounded-lg bg-[#272727] has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-flame">
          <div className={cn("absolute inset-y-0 rounded-l-lg transition-[width]", galaxy ? "rounded-r-lg bg-linear-to-r from-[#0e0b20] to-[#4d4376]" : "bg-linear-to-r from-[#633d4d66] to-[#bb81bead]")} style={{ width: galaxy ? "100%" : pos }} />
          <div aria-hidden className="absolute inset-x-3.5 flex h-full items-center justify-between">
            {efforts.map((e, i) => <i key={e} className={cn("w-1 rounded-full bg-white/25", i === 1 ? "h-3.5" : "h-1")} />)}
          </div>
          {galaxy && <Galaxy />}
          <svg aria-hidden viewBox="0 0 36 36" className={cn("pointer-events-none absolute top-1/2 -translate-1/2 transition-[left]", galaxy ? "size-10 drop-shadow-[0_0_7px_#836cffaa]" : "size-9 drop-shadow-[0_0_5px_#ff599644]")} style={{ left: pos }} strokeWidth="2.1" stroke={galaxy ? "#31216b" : "#56132f"} fill={galaxy ? `url(#${id})` : "#ff95bc"}>
            <defs><linearGradient id={id} x2=".8" y2="1"><stop stopColor="#83d8ff"/><stop offset=".58" stopColor="#ae96ff"/><stop offset="1" stopColor="#e2a3ff"/></linearGradient></defs>
            {[false, true].map((flip) => <g key={String(flip)} transform={flip ? "translate(36) scale(-1 1)" : undefined}>
              <path d="M18 6C17 1 10 1 9 7C5 7 3 11 4 15C0 18 1 24 5 26C4 33 14 36 18 30Z"/>
              <path fill="none" d="M9 7q0 3 2 4M5 26q4 1 6-2M18 19q-4 0-5-4"/>
            </g>)}
          </svg>
          <input type="range" aria-label="Verifier effort" aria-description="Medium is recommended" aria-valuetext={efforts[step]} min={0} max={efforts.length - 1} value={step} onChange={(e) => setStep(e.target.valueAsNumber)} className="absolute -inset-y-1.5 h-[42px] w-full cursor-grab appearance-none opacity-0 active:cursor-grabbing [&::-webkit-slider-thumb]:w-8 [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:w-8" />
        </div>
        <span className="ml-[max(0px,20%-36px)] text-label">Recommended</span>
      </div>
    </section>
  )
}
