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
    const onChange = () => setRoute(current())
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  return route
}
