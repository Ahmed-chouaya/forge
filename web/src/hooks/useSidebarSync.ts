import { useEffect } from "react"
import { trayCount } from "../session"
import type { Entry } from "../ui/company"

export function useSidebarSync(inboxCount: number, activeDept: string | null, departments: Entry[]) {
  const index = departments.findIndex(d => d.id === activeDept)
  useEffect(() => trayCount(inboxCount), [inboxCount])
  useEffect(() => {
    if (index < 0) return
    const list = document.querySelector('nav[aria-label="Departments"]')
    const link = list?.querySelector('[aria-current="page"]')
    if (!list || !link) return
    const observer = new ResizeObserver(() => link.scrollIntoView({ block: "nearest" }))
    observer.observe(list)
    return () => observer.disconnect()
  }, [activeDept, index])
}
