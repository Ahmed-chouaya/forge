// Plain titles for the chief of staff's chat cards, built from the fields forge records on them.

const repoOf = (seg: string) => (/^\d+$/.test(seg) ? `repository ${seg}` : seg)

// The plain words for a forge_api call as forge records it ("POST /api/repos/Systms/team/tasks/T1 retry"):
// past tense once done, the request itself when refused; the raw call when it is not one we know.
export function callTitle(raw: string, done: boolean): string {
  const say = (past: string, now: string) => (done ? past : now)
  if (raw === "PUT /api/settings") return say("Changed the App settings", "Change the App settings")
  if (raw === "POST /api/repos") return say("Registered a repository", "Register a repository")
  const project = /^POST \/api\/projects (.+)$/.exec(raw)?.[1]
  if (project) return say(`Created the project ${project}`, `Create the project ${project}`)
  // "PUT /api/schedules/s1 lead Docs check in Systms", "DELETE /api/schedules/s1 Docs check in Systms"
  const routine = /^(PUT|DELETE) \/api\/schedules\/[^/\s]+ (.+) in (\S+)$/.exec(raw)
  if (routine) {
    const name = routine[1] === "PUT" ? routine[2]!.replace(/^\S+ /, "") : routine[2]!
    return routine[1] === "PUT" ? say(`Changed the routine ${name} in ${routine[3]}`, `Change the routine ${name} in ${routine[3]}`) : say(`Removed the routine ${name} in ${routine[3]}`, `Remove the routine ${name} in ${routine[3]}`)
  }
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
  if (method === "POST" && rest === "/team") return say(`Started a team on ${repo}`, `Start a team on ${repo}`)
  if (method === "POST" && rest === "/schedules" && what) {
    const name = what.replace(/^\S+ ?/, "") || "a routine"
    return say(`Added the routine ${name} in ${repo}`, `Add the routine ${name} in ${repo}`)
  }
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
  if (path === "/api/company") return "Change the departments"
  const what = keys.length ? keys.join(" and ") : "settings"
  const seg = /^\/api\/repos\/([^/]+)/.exec(path)?.[1]
  return seg ? `Change the ${what} of ${repoOf(seg)}` : `Change ${path}`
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
  if (/needs? a turn the owner started/.test(reason)) return "Not done: the chief of staff can only act in a reply to your own message. Ask it again."
  if (/never-ship list/.test(reason)) return "Not done: that repository is on your never-ship list. Change the list in App settings if you really mean it."
  const limit = /limit of (\d+) new (projects|teams) in 24 hours/.exec(reason)
  if (limit) return `Not done: the chief may create ${limit[1]} new ${limit[2]} in 24 hours, and that is reached. Raise it in App settings, or wait.`
  if (/outside your projects folder|the folder is the owner's/.test(reason)) return "Not done: the chief works only in your projects folder (App settings)."
  if (/was made by the owner/.test(reason)) return "Not done: that routine is yours. The chief changes only routines it made."
  if (/the department .* is off/.test(reason)) return "Not done: that department is off. Switch it on on its page first."
  if (/the department .* (may not|does not cover)|no department|name the routine's department/.test(reason)) return "Not done: that department may not do this here. Pick a department whose permission and projects allow it."
  if (/intake queue .*full/.test(reason)) return "Not done: the lead already has 10 outside texts to plan. Try again later."
  if (/owner-only/.test(reason)) return "This is yours to change: use Settings, or ask it to propose it."
  const many = /(\d+) delegates already running/.exec(reason)
  if (many) return `Not started: ${many[1]} helpers are already running in this chat. Ask again when one is done.`
  if (/no registered repository is called|folder name, not the number/.test(reason)) return "Not done: it named a project forge does not know. Ask again with the project's folder name."
  if (/reads only its own project|own project only/.test(reason)) return "Not done: a lead works only in its own project."
  if (/the owner stopped everything/.test(reason)) return "Everything is stopped: press Start again first."
  const twins = /more than one registered repository is called (\S+)/.exec(reason)
  if (twins) return `Not done: more than one project is called ${twins[1]}, so forge cannot tell which. Rename one of the folders, then ask again.`
  if (/already decided/.test(reason)) return "Already decided: Apply or Decline was pressed first. Nothing to do."
  if (/proposal is stale/.test(reason)) return "Not applied: these settings changed after it was proposed. Ask again if you still want it."
  const task = /unknown task (\S+)/.exec(reason)
  if (task) return `Not done: the board has no task ${task[1]}. Ask it to read the board and try again.`
  if (/still working/.test(reason)) return "Not done: the agent is still working. Ask again when it has finished."
  if (/can be proposed|propose takes/.test(reason)) return "Not proposed: only a project's config, method or features, a team's brief and models, or the departments can be proposed."
  if (/^409\b/.test(reason)) return "Not done: it clashes with the project's current state. Look at the project, then ask again."
  if (/^404\b/.test(reason)) return "Not done: forge has nothing by the name it used. Ask again with the exact name."
  return "Not done: forge refused it, for the reason below. Ask again in other words, or do it yourself."
}

// Identical refusals in one reply (same call, same reason) show as one card with a count.
export function groupRefusals<T extends { title: string; note: string }>(cards: T[]): { card: T; times: number }[] {
  const out: { card: T; times: number }[] = []
  for (const card of cards) {
    const same = out.find((g) => g.card.title === card.title && g.card.note === card.note)
    if (same) same.times++
    else out.push({ card, times: 1 })
  }
  return out
}

type Obj = Record<string, unknown>
const named = (x: unknown) => (x && typeof x === "object" ? String((x as Obj).name ?? (x as Obj).id ?? JSON.stringify(x)) : String(x))
const SWITCHES: Record<string, string> = { gate: "the merge gate", ratchet: "the ratchet", requireVerification: "required verification", requireEvidence: "required evidence", protectConfig: "config protection", sparks: "spark review" }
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
      else out.push(...entryChanges(`${one} ${name}`, old, x))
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
  if ((key === "rules" || key === "browser") && after && typeof after === "object") {
    const b = (before && typeof before === "object" ? before : {}) as Obj
    const a = after as Obj
    const label = key === "rules" ? "rules option" : "browser setting"
    return [
      ...Object.entries(a).filter(([k, v]) => JSON.stringify(b[k]) !== JSON.stringify(v)).map(([k, v]) => `Change the ${label} ${k} to \`${short(v)}\``),
      ...Object.keys(b).filter((k) => !(k in a)).map((k) => `Remove the ${label} ${k}`),
    ]
  }
  if (key === "departments") return departmentLines(before, after)
  if (key === "brief") return ["Rewrite the team's brief"]
  if (key === "models" && after && typeof after === "object") return Object.entries(after as Obj).filter(([, m]) => m).map(([role, m]) => `Use ${String(m)} for the ${role}`)
  return [`Set ${key} to ${short(after)}`]
}

type Dept = { id: string; name?: string; purpose?: string; enabled?: boolean; repos?: "all" | string[]; model?: string; permission?: string }
const depts = (v: unknown) => new Map((Array.isArray(v) ? (v as Dept[]) : []).map((d) => [d.id, d]))
const projects = (r: Dept["repos"]) => (Array.isArray(r) ? `${r.length} project${r.length === 1 ? "" : "s"}` : "all projects")

// Departments diffed by id: "Add the department Docs: plan, all projects, default model".
function departmentLines(before: unknown, after: unknown): string[] {
  const was = depts(before)
  const now = depts(after)
  const out: string[] = []
  for (const [id, d] of now) {
    const old = was.get(id)
    const name = d.name ?? id
    if (!old) {
      out.push(`Add the department ${name}: ${d.permission}, ${projects(d.repos)}, ${d.model || "default model"}${d.enabled === false ? ", off" : ""}`)
      continue
    }
    const parts: string[] = []
    if (old.name !== d.name) parts.push(`name to ${d.name}`)
    if (old.permission !== d.permission) parts.push(`permission to ${d.permission}`)
    if (old.enabled !== d.enabled) parts.push(d.enabled ? "switch on" : "switch off")
    if (JSON.stringify(old.repos) !== JSON.stringify(d.repos)) parts.push(`projects to ${projects(d.repos)}`)
    if ((old.model ?? "") !== (d.model ?? "")) parts.push(`model to ${d.model || "default"}`)
    if (old.purpose !== d.purpose) parts.push("new purpose")
    if (parts.length) out.push(`Change the department ${old.name ?? id}: ${parts.join(", ")}`)
  }
  for (const [id, d] of was) if (!now.has(id)) out.push(`Remove the department ${d.name ?? id}`)
  return out.length ? out : ["No change to the departments"]
}

// What gives the departments more power: a new plan department, or one raised to plan. Removing, switching off,
// renaming or lowering one loosens nothing.
function looserDepartments(after: unknown, now: unknown): string[] {
  const was = depts(now)
  return [...depts(after).values()].flatMap((d) => {
    const old = was.get(d.id)
    if (d.permission !== "plan" || old?.permission === "plan") return []
    return [old ? `Change the department ${old.name ?? d.id}: permission to plan (its routines may message leads)` : `Add the department ${d.name ?? d.id} with permission plan (its routines may message leads)`]
  })
}

// How an existing check or verifier changes: a new command reads as a replacement, every other field by name.
function entryChanges(what: string, old: Obj, x: Obj): string[] {
  const out: string[] = []
  if (x.command !== old.command && x.command !== undefined) out.push(`Replace the ${what}: it now runs \`${String(x.command)}\` instead of ${old.command !== undefined ? `\`${String(old.command)}\`` : old.kind === "browser" ? "the browser check" : "nothing"}`)
  for (const k of new Set([...Object.keys(old), ...Object.keys(x)])) {
    if (k === "name" || k === "command" || JSON.stringify(old[k]) === JSON.stringify(x[k])) continue
    out.push(x[k] === undefined ? `Change the ${what}: drop ${k} (was \`${short(old[k])}\`)` : `Change the ${what}: ${k} is now \`${short(x[k])}\` (was ${old[k] === undefined ? "not set" : `\`${short(old[k])}\``})`)
  }
  return out
}

// What a patch can make looser than now, so Apply asks first: a method switch turned off (spark review included,
// as in Settings), any change to or removal of an existing check or verifier, a protected path dropped, and any change
// to the rules or browser options. Adding a check, a verifier or a protected path never asks.
export function looserLines(patch: Obj, now: Obj): string[] {
  return Object.entries(patch).flatMap(([key, after]) => {
    if (key === "method" && after && typeof after === "object") return looserLines(after as Obj, (now.method ?? {}) as Obj)
    if (key === "departments") return looserDepartments(after, now.departments)
    return changeLines(key, now[key], after).filter((l) => /^(Turn off|Remove the|Stop protecting|Replace the|Change the)/.test(l))
  })
}

// A helper's chat text starts with "Helper: README (done):", which its card already shows.
export const helperBody = (text: string) => text.replace(/^[^\n]*\((done|stopped)\):\n\n/, "")
