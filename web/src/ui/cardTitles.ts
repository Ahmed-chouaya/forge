// Plain titles for the orchestrator's chat cards, built from the fields forge records on them.

const repoOf = (seg: string) => (/^\d+$/.test(seg) ? `repository ${seg}` : seg)

// The plain words for a forge_api call as forge records it ("POST /api/repos/Systms/team/tasks/T1 retry"):
// past tense once done, the request itself when refused; the raw call when it is not one we know.
export function callTitle(raw: string, done: boolean): string {
  const say = (past: string, now: string) => (done ? past : now)
  if (raw === "PUT /api/settings") return say("Changed the App settings", "Change the App settings")
  const m = /^(POST|PUT) \/api\/repos\/([^/\s]+)(\S*)(?: (.+))?$/.exec(raw)
  if (!m) return toolTitle(raw) ?? raw
  const [, method, seg, rest, what] = m
  const repo = repoOf(seg!)
  const task = /^\/team\/tasks\/([^/]+)$/.exec(rest!)?.[1]
  if (task && what === "retry") return say(`Retried ${task} in ${repo}`, `Retry ${task} in ${repo}`)
  if (task && what === "cancel") return say(`Cancelled ${task} in ${repo}`, `Cancel ${task} in ${repo}`)
  if (rest === "/team/chat") return say(`Messaged the ${repo} lead`, `Message the ${repo} lead`)
  if (rest === "/team/meeting") return say(`Asked the ${repo} lead for a report`, `Ask the ${repo} lead for a report`)
  if (rest === "/backlog") return say(`Added an idea to ${repo}`, `Add an idea to ${repo}`)
  if (method === "PUT" && rest === "/team") {
    if (what === "running=false") return say(`Paused the ${repo} team`, `Pause the ${repo} team`)
    if (what === "running=true") return say(`Started the ${repo} team`, `Start the ${repo} team`)
    return say(`Changed the ${repo} team`, `Change the ${repo} team`)
  }
  if (rest === "/jobs" && what === "check") return say(`Ran checks in ${repo}`, `Run checks in ${repo}`)
  if (rest === "/jobs" && what === "verify") return say(`Ran verification in ${repo}`, `Run verification in ${repo}`)
  if (rest === "/jobs" && what === "discover") return say(`Discovered pages in ${repo}`, `Discover pages in ${repo}`)
  return raw
}

// "Change the checks of Systms" from the patched keys and the repository in the path.
export function proposalTitle(path: string, keys: string[]): string {
  const what = keys.length ? keys.join(" and ") : "settings"
  const seg = /^\/api\/repos\/([^/]+)/.exec(path)?.[1]
  return seg ? `Change the ${what} of ${repoOf(seg)}` : path === "/api/settings" ? `Change the ${what} in App settings` : `Change ${path}`
}

// The other tools as forge records them on a refused card ("delegate Systms", "propose /api/repos/Systms/config").
const TOOLS: Record<string, string> = { delegate: "Start a read-only helper", propose: "Propose a change", task_cancel: "Stop a helper", task_status: "Read a helper's progress" }

export function toolTitle(raw: string): string | undefined {
  const [, tool, arg] = /^(\w+)(?: (.+))?$/.exec(raw) ?? []
  const base = tool ? TOOLS[tool] : undefined
  if (!base || !arg) return base
  if (tool === "delegate") return `${base} in ${arg}`
  const m = /^\/api\/repos\/([^/]+)\/(\w+)$/.exec(arg)
  return m ? `${base} to the ${m[2]} of ${repoOf(m[1]!)}` : base
}

// Why forge refused, in the owner's words, with what to do. The raw reason stays on the card as small print.
export function refusalText(reason: string): string {
  if (/needs? a turn the owner started/.test(reason)) return "Not done: the orchestrator can only act in a reply to your own message. Ask it again."
  if (/owner-only/.test(reason)) return "This is yours to change: use Settings, or ask it to propose it."
  const many = /(\d+) delegates already running/.exec(reason)
  if (many) return `Not started: ${many[1]} helpers are already running in this chat. Ask again when one is done.`
  if (/no registered repository is called|folder name, not the number/.test(reason)) return "Not done: it named a project forge does not know. Ask again with the project's folder name."
  if (/reads only its own project|own project only/.test(reason)) return "Not done: a lead works only in its own project."
  return "Not done."
}

type Obj = Record<string, unknown>
const named = (x: unknown) => (x && typeof x === "object" ? String((x as Obj).name ?? (x as Obj).id ?? JSON.stringify(x)) : String(x))
const SWITCHES: Record<string, string> = { gate: "the merge gate", ratchet: "the ratchet", requireVerification: "required verification", requireEvidence: "required evidence", protectConfig: "config protection", sparks: "sparks" }
const short = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v)
  return s && s.length > 60 ? `${s.slice(0, 59)}…` : String(s)
}

// One proposed key in plain words: "Add a check named lint that runs `true`". Backticks mark code.
export function changeLines(key: string, before: unknown, after: unknown): string[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return [`No change to the ${key}`]
  if (typeof after === "boolean") return [`Turn ${after ? "on" : "off"} ${SWITCHES[key] ?? key}`]
  const list = (v: unknown) => (Array.isArray(v) ? v : [])
  if (key === "checks" || key === "verifiers") {
    const one = key === "checks" ? "check" : "verifier"
    const was = new Map(list(before).map((x) => [named(x), x as Obj]))
    const now = new Map(list(after).map((x) => [named(x), x as Obj]))
    const out: string[] = []
    for (const [name, x] of now) {
      const old = was.get(name)
      const runs = x.command ? ` that runs \`${String(x.command)}\`` : ""
      if (!old) out.push(x.kind === "browser" ? `Add a browser verifier named ${name}` : `Add a ${one} named ${name}${runs}`)
      else if (JSON.stringify(old) !== JSON.stringify(x)) out.push(x.command !== old.command ? `Make the ${one} ${name} run \`${String(x.command)}\`` : `Change the ${one} ${name}`)
    }
    for (const name of was.keys()) if (!now.has(name)) out.push(`Remove the ${one} named ${name}`)
    return out
  }
  if (key === "protect") {
    const was = list(before).map(String)
    const now = list(after).map(String)
    return [...now.filter((p) => !was.includes(p)).map((p) => `Protect \`${p}\``), ...was.filter((p) => !now.includes(p)).map((p) => `Stop protecting \`${p}\``)]
  }
  if (key === "method" && after && typeof after === "object") {
    const b = (before && typeof before === "object" ? before : {}) as Obj
    return Object.entries(after as Obj).filter(([k, v]) => JSON.stringify(b[k]) !== JSON.stringify(v)).flatMap(([k, v]) => changeLines(k, b[k], v))
  }
  if (key === "brief") return ["Rewrite the team's brief"]
  if (key === "models" && after && typeof after === "object") return Object.entries(after as Obj).filter(([, m]) => m).map(([role, m]) => `Use ${String(m)} for the ${role}`)
  return [`Set ${key} to ${short(after)}`]
}

// What a patch makes looser than now: a switch turned off, a check, verifier or protected path removed.
export function looserLines(patch: Obj, now: Obj): string[] {
  return Object.entries(patch).flatMap(([key, after]) => {
    if (key === "method" && after && typeof after === "object") return looserLines(after as Obj, (now.method ?? {}) as Obj)
    return changeLines(key, now[key], after).filter((l) => /^(Turn off|Remove the|Stop protecting)/.test(l))
  })
}

// A helper's chat text starts with "Helper: README (done):", which its card already shows.
export const helperBody = (text: string) => text.replace(/^[^\n]*\((done|stopped)\):\n\n/, "")
