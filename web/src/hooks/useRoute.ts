import { useEffect, useState } from "react"

export type Route =
  | { page: "repo"; repo: number; tab: string; item?: string }
  | { page: "inbox" }
  | { page: "settings" }
  | { page: "pyre" }
  | { page: "home" }
  | { page: "chat"; id: string }

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent)
  if (parts[0] === "r" && parts[1] && /^\d+$/.test(parts[1])) return { page: "repo", repo: Number(parts[1]), tab: parts[2] ?? "overview", item: parts[3] }
  if (parts[0] === "inbox") return { page: "inbox" }
  if (parts[0] === "settings") return { page: "settings" }
  if (parts[0] === "pyre") return { page: "pyre" }
  if (parts[0] === "c" && parts[1]) return { page: "chat", id: parts[1] }
  return { page: "home" }
}

export const href = {
  repo: (repo: number, tab = "overview", item?: string) => `#/r/${repo}/${tab}${item ? `/${encodeURIComponent(item)}` : ""}`,
  inbox: "#/inbox",
  settings: "#/settings",
  pyre: "#/pyre",
  chat: (id: string) => `#/c/${encodeURIComponent(id)}`,
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(location.hash))
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  return route
}
