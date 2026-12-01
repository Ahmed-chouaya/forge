export type Route =
  | { page: "repo"; repo: number; tab: string; item?: string }
  | { page: "inbox" }
  | { page: "settings" }
  | { page: "pyre" }
  | { page: "hq" }
  | { page: "home" }
  | { page: "chat"; id: string }
  | { page: "dept"; id: string }

const OLD_TABS: Record<string, { tab: string; item?: string; keepItem: boolean }> = {
  overview: { tab: "runs", keepItem: true },
  agents: { tab: "runs", keepItem: true },
  features: { tab: "quality", item: "features", keepItem: false },
  rules: { tab: "quality", keepItem: false },
}

function parts(hash: string) {
  return hash.replace(/^#\/?/, "").split("/").filter(Boolean).map((p) => {
    try { return decodeURIComponent(p) } catch { return p }
  })
}

export function parseRoute(hash: string): Route {
  const p = parts(hash)
  if (p[0] === "r" && p[1] && /^\d+$/.test(p[1])) {
    const tab = p[2] ?? "team"
    const old = OLD_TABS[tab]
    if (old) return { page: "repo", repo: Number(p[1]), tab: old.tab, item: old.keepItem ? p[3] : old.item }
    return { page: "repo", repo: Number(p[1]), tab, item: p[3] }
  }
  if (p[0] === "inbox") return { page: "inbox" }
  if (p[0] === "settings") return { page: "settings" }
  if (p[0] === "pyre") return { page: "pyre" }
  if (p[0] === "c" && p[1]) return { page: "chat", id: p[1] }
  if (p[0] === "chat") return { page: "home" }
  if (p[0] === "d" && p[1]) return { page: "dept", id: p[1] }
  return { page: "hq" }
}

export const href = {
  repo: (repo: number, tab = "team", item?: string) => `#/r/${repo}/${tab}${item ? `/${encodeURIComponent(item)}` : ""}`,
  inbox: "#/inbox",
  settings: "#/settings",
  pyre: "#/pyre",
  chat: (id: string) => `#/c/${encodeURIComponent(id)}`,
  hq: "#/",
  newChat: "#/chat",
  dept: (id: string) => `#/d/${encodeURIComponent(id)}`,
}

export function canonicalHash(hash: string): string | null {
  const p = parts(hash)
  if (p[0] !== "r" || !p[2] || !OLD_TABS[p[2]]) return null
  const r = parseRoute(hash)
  return r.page === "repo" ? href.repo(r.repo, r.tab, r.item) : null
}
