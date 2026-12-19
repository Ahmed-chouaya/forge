export const desktop = typeof window !== "undefined" && "__FORGE_DESKTOP__" in window
export const remote = typeof location !== "undefined" && location.protocol === "https:"
export const mobileApp = typeof navigator !== "undefined" && navigator.userAgent.includes("ForgeMobile/")
export const directMedia = remote && (mobileApp || !navigator.serviceWorker)
export const changeHost = () => location.assign("forge-setup://connect")
let token: string | null = null

async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("forge", 1)
    request.onupgradeneeded = () => request.result.createObjectStore("session")
    request.onerror = () => reject(new Error("Allow site storage for Forge to sign in."))
    request.onsuccess = () => resolve(request.result)
  })
}

async function session(next?: string, expired?: string) {
  const db = await database()
  return new Promise<string | null>((resolve, reject) => {
    const tx = db.transaction("session", "readwrite")
    const store = tx.objectStore("session")
    const get = store.get("token")
    get.onsuccess = () => {
      if (next) store.put(next, "token")
      else if (expired && get.result === expired) store.delete("token")
    }
    tx.oncomplete = () => { db.close(); resolve(next ?? get.result ?? null) }
    tx.onabort = () => { db.close(); reject(new Error("Could not save this sign-in. Check your browser’s storage settings.")) }
  })
}

export async function prepare() {
  if (!remote) return true
  if (!window.indexedDB) throw new Error("This browser needs site storage for remote access.")
  token = await session()
  if (directMedia) return Boolean(token)
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
  if (!navigator.serviceWorker.controller) {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Forge could not start. Reload the page or check browser permissions.")), 15000)
      navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(timeout); resolve() }, { once: true })
    })
  }
  return Boolean(token)
}

export async function signIn(value: string) {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error("Invalid sign-in response")
  token = await session(value)
}

export async function pairDevice(pair: string) {
  if (!remote || !/^[a-f0-9]{64}$/.test(pair)) throw new Error("Invalid pairing code")
  const response = await fetch("/api/login", {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Forge": "1" },
    body: JSON.stringify({ pair }),
  })
  if (!response.ok) throw new Error("Pairing failed")
  await signIn((await response.json()).token)
}

export async function apiFetch(path: string, init: RequestInit = {}) {
  const url = new URL(path, location.origin)
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) throw new Error("Invalid API address")
  const headers = new Headers(init.headers)
  const current = token
  if (current) headers.set("Authorization", "Bearer " + current)
  const response = await fetch(url, { ...init, headers, redirect: "error" })
  if (current && token === current && (response.status === 401 || (remote && response.status === 403 && url.pathname === "/api/repos"))) {
    token = null
    try { await session(undefined, current) } finally { location.reload() }
  }
  return response
}

let inbox = 0
export function trayCount(count: number) {
  inbox = count
  if (desktop) document.title = "Forge|" + count + "|count"
}

export async function desktopEvents() {
  while (desktop) {
    try {
      const res = await apiFetch("/api/events")
      if (res.ok && res.body) {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
        let buffer = ""
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += value
          const frames = buffer.split("\n\n")
          buffer = frames.pop() ?? ""
          for (const frame of frames) {
            if (!frame.startsWith("data:")) continue
            const alert = JSON.parse(frame.slice(5))
            if (!alert.native || (!remote && alert.agentOnly) || !["failure", "decision", "briefing"].includes(alert.kind)) continue
            document.title = "Forge|" + inbox + "|" + alert.kind
            await new Promise((resolve) => setTimeout(resolve, 350))
            trayCount(inbox)
          }
        }
      }
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 5000))
      continue
    }
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }
}
