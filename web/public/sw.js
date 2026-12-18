const shell = "forge-shell-v1"
const fixed = ["/", "/icon-192.png", "/icon-512.png", "/manifest.webmanifest"]

self.addEventListener("install", (event) => event.waitUntil((async () => {
  const cache = await caches.open(shell)
  await cache.addAll(fixed)
  const index = await (await cache.match("/")).text()
  const files = [...index.matchAll(/(?:src|href)="(\/assets\/[\w.-]+)"/g)].map((m) => m[1])
  await cache.addAll(files)
  await self.skipWaiting()
})()))

self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith("forge-shell-") && name !== shell) await caches.delete(name)
  }
  await self.clients.claim()
})()))

async function media(request) {
  const token = await new Promise((resolve, reject) => {
    const open = indexedDB.open("forge", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("session")
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const read = open.result.transaction("session").objectStore("session").get("token")
      read.onsuccess = () => resolve(read.result)
      read.onerror = () => reject(read.error)
      open.result.close()
    }
  })
  if (!token) return new Response("Sign in to Forge", { status: 401 })
  const headers = new Headers(request.headers)
  headers.set("Authorization", "Bearer " + token)
  return fetch(request.url, { headers, redirect: "error", cache: "no-store", mode: "same-origin" })
}

self.addEventListener("fetch", (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return
  if (url.pathname.startsWith("/api/")) {
    if (!request.headers.has("authorization") && /^\/api\/(uploads\/|repos\/\d+\/(files|evidence)\/)/.test(url.pathname)) event.respondWith(media(request))
    return
  }
  if (!fixed.includes(url.pathname) && !url.pathname.startsWith("/assets/")) return
  event.respondWith((async () => {
    let response
    try {
      response = await fetch(request)
    } catch {
      return await caches.match(url.pathname, { cacheName: shell }) ?? Response.error()
    }
    if (response.ok && !url.search && !response.redirected) {
      await caches.open(shell).then(async cache => {
        await cache.put(request, response.clone())
        if (url.pathname !== "/") return
        const html = await response.clone().text()
        for (const entry of await cache.keys()) {
          const path = new URL(entry.url).pathname
          if (path.startsWith("/assets/") && !html.includes(path)) await cache.delete(entry)
        }
      }).catch(() => {})
    }
    return response
  })())
})

self.addEventListener("push", (event) => {
  const { title, link } = event.data?.json() ?? {}
  if (!["Forge needs you", "A Forge run failed", "Your briefing is ready"].includes(title)) return
  event.waitUntil(self.registration.showNotification(title, { icon: "/icon-192.png", data: link === "#/c/briefing" ? link : "#/inbox" }))
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const path = event.notification.data === "#/c/briefing" ? "/#/c/briefing" : "/#/inbox"
  event.waitUntil(self.clients.openWindow(new URL(path, self.location.origin).href))
})
