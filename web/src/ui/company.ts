import type { Company, Department } from "../api"
import type { Schedule } from "../views/Automations"

// Engineering, Quality and Release are what forge already does: shown as departments, never records, no switch.
export const FIXED: { id: string; name: string; purpose: string }[] = [
  { id: "engineering", name: "Engineering", purpose: "Each project's team: lead, workers, verifier." },
  { id: "quality", name: "Quality", purpose: "Verifier, Sparks, Judge and gate. Cannot be switched off." },
  { id: "release", name: "Release", purpose: "Ships and deploys each project by its ship policy (Release tab)." },
]

// Built-in records: they can be switched off, never removed.
export const BUILTIN_IDS = ["product", "maintenance", "support", "office"]

// The seven built-in entries in a fixed order; custom departments follow.
const ORDER = ["office", "product", "engineering", "quality", "release", "maintenance", "support"]

export type Entry = { id: string; name: string; purpose: string; record?: Department }

export function entries(company: Company | null | undefined): Entry[] {
  const records = company?.departments ?? []
  const all: Entry[] = [...records.map((d) => ({ id: d.id, name: d.name, purpose: d.purpose, record: d })), ...FIXED]
  const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length)
  return all.sort((a, b) => rank(a.id) - rank(b.id))
}

export const routinesOf = (company: Company | null | undefined, id: string): Schedule[] => company?.routines?.[id] ?? []

export function nextRun(list: Schedule[]): number | null {
  const times = list.map((s) => s.nextRun).filter((t): t is number => typeof t === "number")
  return times.length ? Math.min(...times) : null
}

export const when = (t: number | null) => (t ? new Date(t * 1000).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "none planned")
