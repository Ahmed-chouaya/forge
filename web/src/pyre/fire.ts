// Pyre pixel-fire engine. Framework-free: give it a <canvas> inside a positioned parent.
//
// "molten": fire fills the box from the bottom like a liquid gauge, flames bend toward the
//   pointer, a press sends a burst. Adapted from Serafim's PixelFireButton (MIT, 21st.dev).
// "flame": the classic doom-fire spread, translucent above the background.
//   github.com/filipedeschamps/doom-fire-algorithm

const STEPS = 38
export const CELL = 3
const TICK = 1000 / 30 // 30fps reads closer to the original than 60
const EMBER = [218, 58, 0] as const // keep in sync with --color-ember

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function buildPalette(alpha: number) {
  const p = new Uint8Array(STEPS * 4)
  for (let s = 0; s < STEPS; s++) {
    const t = s / (STEPS - 1)
    let r: number, g: number, b: number
    if (t < 0.4) {
      const e = t / 0.4
      r = lerp(120, 218, e); g = lerp(20, 58, e); b = 0
    } else if (t < 0.75) {
      const e = (t - 0.4) / 0.35
      r = lerp(218, 255, e); g = lerp(58, 138, e); b = lerp(0, 42, e)
    } else {
      const e = (t - 0.75) / 0.25
      r = 255; g = lerp(138, 228, e); b = lerp(42, 157, e)
    }
    p[s * 4] = r; p[s * 4 + 1] = g; p[s * 4 + 2] = b
    p[s * 4 + 3] = Math.round(t ** 1.2 * alpha)
  }
  return p
}

export type FireMode = "molten" | "flame"

export interface FireOptions {
  mode: FireMode
  lit: boolean
  /** Also burn while the parent is hovered or keyboard-focused. */
  igniteOnHover?: boolean
  /** flame mode: how high the flames reach, as a fraction of the canvas height. */
  reach?: number
  paused?: boolean
}

export interface FireController {
  setLit(lit: boolean): void
  stop(): void
}

export function startFire(canvas: HTMLCanvasElement, opts: FireOptions): FireController {
  const ctx = canvas.getContext("2d")
  const parent = canvas.parentElement
  if (!ctx || !parent) return { setLit() {}, stop() {} }

  const reduced = opts.paused || matchMedia("(prefers-reduced-motion: reduce)").matches
  const molten = opts.mode === "molten"
  const palette = buildPalette(molten ? 180 : 255)
  const off = new AbortController()

  let lit = opts.lit, hover = parent.matches(":hover"), focus = parent.matches(":focus-visible"), pressed = false, visible = true
  let cols = 0, rows = 0, pointerX = 0
  let heat = new Uint8Array(0), waterline = new Float32Array(0)
  let img: ImageData | null = null
  let level = molten && lit ? 1 : 0
  let maxHeat = 0, burst = 0, wasPressed = false
  let raf = 0, lastT = 0, acc = 0

  const burning = () => lit || (!!opts.igniteOnHover && (hover || focus))

  function spread(decay: () => number) {
    for (let y = 0; y < rows - 1; y++) {
      for (let x = 0; x < cols; x++) {
        const nx = Math.min(cols - 1, Math.max(0, x + ((Math.random() * 3) | 0) - 1))
        const v = (heat[(y + 1) * cols + x] ?? 0) - decay()
        heat[y * cols + nx] = v > 0 ? v : 0
      }
    }
  }

  function tick() {
    const on = burning()
    const top = STEPS - 1

    if (!molten) {
      // average decay chosen so flames die out at `reach` of the height
      const cool = (2 * top) / ((opts.reach ?? 1) * rows) + 1
      for (let x = 0; x < cols; x++) heat[(rows - 1) * cols + x] = on ? top : 0
      spread(() => (Math.random() * cool) | 0)
      return
    }

    // churning waterline: random walk per column, smoothed 1-2-1
    for (let x = 0; x < cols; x++)
      waterline[x] = Math.max(-4, Math.min(4, (waterline[x] ?? 0) + (Math.random() - 0.5) * 1.6))
    for (let x = 1; x < cols - 1; x++)
      waterline[x] = ((waterline[x - 1] ?? 0) + (waterline[x] ?? 0) * 2 + (waterline[x + 1] ?? 0)) / 4

    const cool = on ? 0 : 1 // harsher cooling while going out
    spread(() => 1 + cool + ((Math.random() * 2.4) | 0))

    const churn = level * (1 - level) * 4
    const fill = level * (rows + 6)

    // press pulse: spikes on press, sustains while held, decays after
    if (pressed && !wasPressed) burst = 1
    wasPressed = pressed
    burst = pressed ? Math.max(burst * 0.86, 0.45) : burst * 0.8

    if (!on) { heat.fill(0, (rows - 1) * cols); return }
    for (let x = 0; x < cols; x++) {
      const surface = rows - 1 - Math.floor(fill + (waterline[x] ?? 0) * (0.4 + churn))
      if (level > 0.02 && surface >= 0 && surface < rows) {
        heat[surface * cols + x] = top // the molten surface line burns at max heat
        if (surface + 1 < rows) heat[(surface + 1) * cols + x] = top
      }
      if (level <= 0.97) continue
      if (burst > 0.05) {
        heat[(rows - 1) * cols + x] = top
        heat[(rows - 2) * cols + x] = top
        if (rows > 2 && Math.random() < burst) heat[(rows - 3) * cols + x] = top
        if (Math.random() < burst * 0.3) heat[((Math.random() * rows) | 0) * cols + x] = top
      } else if (hover) {
        heat[(rows - 1) * cols + x] = top
        if (Math.random() < 0.7) heat[(rows - 2) * cols + x] = top - 1
        const d = x - pointerX
        const near = Math.exp(-(d * d) / 18) // flames lean toward the pointer
        if (near > 0.35 && rows > 2) heat[(rows - 3) * cols + x] = top
        if (near > 0.7 && rows > 3) heat[(rows - 4) * cols + x] = top - 2
      } else if (Math.random() < 0.55) {
        heat[(rows - 1) * cols + x] = Math.random() < 0.5 ? top - 10 : top - 16
      }
    }
  }

  // Solid molten body below the fill line (blended over ember), translucent flames above.
  function render() {
    if (!img) return
    if (level === 0 && maxHeat === 0 && !burning()) {
      ctx!.clearRect(0, 0, cols, rows)
      return
    }
    maxHeat = 0
    const d = img.data
    const churn = level * (1 - level) * 4
    const fill = level * (rows + 6)
    for (let x = 0; x < cols; x++) {
      const h = fill + (waterline[x] ?? 0) * (0.4 + churn)
      for (let y = 0; y < rows; y++) {
        const idx = y * cols + x, o = idx * 4
        const v = heat[idx] ?? 0
        if (v > maxHeat) maxHeat = v
        const pi = v * 4
        const a = palette[pi + 3]!
        if (molten && rows - y <= h) {
          d[o] = EMBER[0] + (((palette[pi]! - EMBER[0]) * a) >> 8)
          d[o + 1] = EMBER[1] + (((palette[pi + 1]! - EMBER[1]) * a) >> 8)
          d[o + 2] = EMBER[2] + (((palette[pi + 2]! - EMBER[2]) * a) >> 8)
          d[o + 3] = 255
        } else {
          d[o] = palette[pi]!; d[o + 1] = palette[pi + 1]!; d[o + 2] = palette[pi + 2]!; d[o + 3] = a
        }
      }
    }
    ctx!.putImageData(img, 0, 0)
  }

  // Reduced motion: no animation, just the end state (solid molten, or one still frame of flame).
  function drawStill() {
    if (molten) {
      level = burning() ? 1 : 0
      heat.fill(0)
    } else {
      heat.fill(0)
      for (let i = 0; i < rows * 2; i++) tick()
    }
    render()
  }

  function resize() {
    const c = Math.max(2, Math.ceil((canvas.clientWidth || 160) / CELL))
    const r = Math.max(2, Math.ceil((canvas.clientHeight || 38) / CELL))
    if (c === cols && r === rows) return
    cols = c; rows = r; pointerX = c / 2
    canvas.width = c; canvas.height = r
    heat = new Uint8Array(c * r)
    waterline = new Float32Array(c)
    img = ctx!.createImageData(c, r)
    if (reduced) return drawStill()
    if (!molten && burning()) for (let i = 0; i < r * 2; i++) tick() // flames up on first paint
    render()
  }

  function frame(t: number) {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(64, t - (lastT || t))
    lastT = t
    if (!visible) return
    if (molten) {
      if (burning()) level += (1 - level) * (1 - Math.exp(-dt / 240))
      else if (level > 0) {
        level -= level * (1 - Math.exp(-dt / 320))
        if (level < 0.02) level = 0
      }
    }
    acc += dt
    if (acc >= TICK) { acc %= TICK; tick() }
    render()
  }

  const changed = () => { if (reduced && opts.igniteOnHover) drawStill() }
  const on = (type: string, fn: (e: Event) => void) => parent.addEventListener(type, fn, { signal: off.signal })
  on("pointerenter", () => { hover = true; changed() })
  on("pointerleave", () => { hover = false; pressed = false; changed() })
  on("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width > 0) pointerX = (((e as PointerEvent).clientX - rect.left) / rect.width) * cols
  })
  on("pointerdown", () => { pressed = true })
  on("pointerup", () => { pressed = false })
  on("pointercancel", () => { pressed = false })
  on("keydown", (e) => { const k = (e as KeyboardEvent).key; if (k === "Enter" || k === " ") pressed = true })
  on("keyup", () => { pressed = false })
  on("focusin", () => { focus = parent.matches(":focus-visible"); changed() })
  on("focusout", () => { focus = false; changed() })

  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting })
  io.observe(canvas)
  resize()
  if (!reduced) raf = requestAnimationFrame(frame)

  return {
    setLit(next) { if (next !== lit) { lit = next; if (reduced) drawStill() } },
    stop() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); off.abort() },
  }
}
