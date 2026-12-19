import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { Switch } from "./switch"

const preference = matchMedia("(prefers-reduced-motion: reduce)")
const Motion = createContext({ moving: !preference.matches, reduced: preference.matches, setEnabled: (_on: boolean) => {} })

export const useMotion = () => useContext(Motion)

export function MotionProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(true)
  const [reduced, setReduced] = useState(preference.matches)
  const moving = enabled && !reduced
  useEffect(() => {
    const update = () => setReduced(preference.matches)
    preference.addEventListener("change", update)
    update()
    return () => preference.removeEventListener("change", update)
  }, [])
  useEffect(() => {
    document.documentElement.toggleAttribute("data-paused", !moving)
    return () => document.documentElement.removeAttribute("data-paused")
  }, [moving])
  return <Motion.Provider value={{ moving, reduced, setEnabled }}>{children}</Motion.Provider>
}

export function MotionSwitch() {
  const { moving, reduced, setEnabled } = useMotion()
  return (
    <div className="flex [&>div]:flex-row-reverse" title={reduced ? "Reduced motion is on in system settings" : undefined}>
      <Switch label="Motion" checked={moving} disabled={reduced} onCheckedChange={setEnabled} />
    </div>
  )
}
