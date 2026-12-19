import { createContext, useContext } from "react"

export const StoppedContext = createContext(false)
export const useStopped = () => useContext(StoppedContext)
