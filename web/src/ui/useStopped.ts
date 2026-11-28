import { createContext, useContext } from "react"

// Whether the owner stopped everything (App polls /api/stop-all and provides it to every page).
export const StoppedContext = createContext(false)
export const useStopped = () => useContext(StoppedContext)
