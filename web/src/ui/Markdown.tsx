import type { ReactNode } from "react"

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*(?:[^*]|\*(?!\*))+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i} className="text-ink">{inline(part.slice(2, -2))}</strong>
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={i} className="border border-line bg-surface-2 px-1 text-[0.92em] text-spark [overflow-wrap:anywhere]">{part.slice(1, -1)}</code>
    return part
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
