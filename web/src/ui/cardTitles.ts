// Plain titles for the orchestrator's chat cards, built from the fields forge records on them.

const repoOf = (seg: string) => (/^\d+$/.test(seg) ? `repository ${seg}` : seg)

// The plain words for a forge_api call as forge records it ("POST /api/repos/Systms/team/tasks/T1 retry"):
// past tense once done, the request itself when refused; the raw call when it is not one we know.
export function callTitle(raw: string, done: boolean): string {
  const say = (past: string, now: string) => (done ? past : now)
  if (raw === "PUT /api/settings") return say("Changed the App settings", "Change the App settings")
  const m = /^(POST|PUT) \/api\/repos\/([^/\s]+)(\S*)(?: (.+))?$/.exec(raw)
  if (!m) return raw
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
