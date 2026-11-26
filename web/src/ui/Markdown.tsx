import { createContext, useContext, type ReactNode } from "react"

/** Turns a repository path mentioned in agent text into a link the owner can open (null: not a link). */
export const FileLinks = createContext<((path: string) => string | null) | null>(null)
const PATH = /^(?:\.\/)?[\w@-][\w./@-]*(?:\/|\.(?:html?|md|png|jpe?g|gif|webp|svg|pdf|css|txt|json|csv))$/

function Code({ text }: { text: string }) {
  const link = useContext(FileLinks)
  const href = link && PATH.test(text) && text.includes("/") ? link(text.replace(/^\.\//, "")) : null
  const code = <code className="border border-line bg-surface-2 px-1 text-[0.92em] text-spark [overflow-wrap:anywhere]">{text}</code>
  return href ? <a href={href} target="_blank" rel="noreferrer" className="underline decoration-flame underline-offset-2 hover:text-flame focus-visible:outline-2 focus-visible:outline-flame">{code}</a> : code
}

/** Bare repository paths in plain text ("see docs/design/mockups/") link too, when the view provides links. */
const BARE_PATH = /((?<![\w/.:])(?:(?:[\w@-]+\/)+[\w@.-]*\.(?:html?|md|png|jpe?g|gif|webp|svg|pdf|css|txt|json|csv)\b|(?:[\w@-]+\/){2,}(?=[\s),.;:]|$)))/g

function FilePath({ text }: { text: string }) {
  const link = useContext(FileLinks)
  const href = link ? link(text) : null
  return href ? <a href={href} target="_blank" rel="noreferrer" className="text-spark underline decoration-flame underline-offset-2 [overflow-wrap:anywhere] hover:text-flame focus-visible:outline-2 focus-visible:outline-flame">{text}</a> : <>{text}</>
}

function paths(text: string, key: number): ReactNode {
  const parts = text.split(BARE_PATH)
  if (parts.length === 1) return text
  return <span key={key}>{parts.map((p, i) => (i % 2 === 1 ? <FilePath key={i} text={p} /> : p))}</span>
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*(?:[^*]|\*(?!\*))+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i} className="text-ink">{inline(part.slice(2, -2))}</strong>
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <Code key={i} text={part.slice(1, -1)} />
    return paths(part, i)
  })
}

export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: string[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(" "))}</p>)
    if (list.length) blocks.push(<ul key={blocks.length} className="grid list-[square] gap-1 pl-5 marker:text-line-strong">{list.map((item, i) => <li key={i}>{inline(item)}</li>)}</ul>)
    para = []
    list = []
  }
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd()
    const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/)
    const heading = line.match(/^#{1,4}\s+(.*)$/)
    if (!line.trim()) flush()
    else if (heading) { flush(); blocks.push(<p key={blocks.length} className="text-xs font-bold text-ink uppercase">{inline(heading[1]!)}</p>) }
    else if (item) { if (para.length) { const p = para; para = []; blocks.push(<p key={blocks.length}>{inline(p.join(" "))}</p>) } list.push(item[1]!) }
    else if (list.length) list[list.length - 1] += ` ${line.trim()}`
    else para.push(line.trim())
  }
  flush()
  return <div className="grid min-w-0 gap-3 text-sm leading-relaxed text-ink/90 [overflow-wrap:anywhere]">{blocks}</div>
}
