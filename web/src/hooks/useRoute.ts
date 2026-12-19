import { useEffect, useState } from "react"
import { canonicalHash, parseRoute, type Route } from "../route"

export { href, parseRoute, type Route } from "../route"

function current(): Route {
  const fixed = canonicalHash(location.hash)
  if (fixed) location.replace(fixed)
  return parseRoute(location.hash)
}

export function useRoute(): Route {
  const [route, setRoute] = useState(current)
  useEffect(() => {
    const home = document.querySelector('header > a[href="#/"]')
    const closeMenu = () => document.querySelector<HTMLButtonElement>('header > [aria-controls="pyre-sidebar"][aria-expanded="true"]:last-child')?.click()
    const onChange = () => {
      closeMenu()
      setRoute(current())
    }
    home?.addEventListener("click", closeMenu)
    window.addEventListener("hashchange", onChange)
    return () => {
      home?.removeEventListener("click", closeMenu)
      window.removeEventListener("hashchange", onChange)
    }
  }, [])
  return route
}

export function useRepositoryTabs(tab: string) {
  useEffect(() => {
    const strip = document.querySelector('nav[aria-label="Repository"]')
    const active = strip?.querySelector('[aria-current="page"]')
    if (!strip || !active) return
    const observer = new ResizeObserver(() => {
      const box = strip.getBoundingClientRect()
      const link = active.getBoundingClientRect()
      if (link.left < box.left) strip.scrollLeft += link.left - box.left
      else if (link.right > box.right) strip.scrollLeft += link.right - box.right
    })
    observer.observe(strip)
    for (const link of strip.children) observer.observe(link)
    return () => observer.disconnect()
  }, [tab])
}
