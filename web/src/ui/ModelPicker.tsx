import { useId, type ReactNode } from "react"
import { ModelMenu } from "../pyre"
import { api, type AppSettings, type ModelOption } from "../api"
import { usePoll } from "../hooks/usePoll"

export function useModels() {
  return usePoll(() => api<ModelOption[]>("/api/models"), 0, "models")
}

const cleanLabel = (label: string) => {
  const short = label.replace(/^(Claude Code|OpenCode)\s*·\s*/, "")
  return short === "default model" ? "Claude's own default" : short
}

export function ModelPicker({ label, value, onChange, hint, allowDefault = true, footer }: { label?: string; value: string; onChange: (ref: string) => void; hint?: string; allowDefault?: boolean; footer?: ReactNode }) {
  const id = useId()
  const models = useModels()
  const settings = usePoll(() => (allowDefault ? api<AppSettings>("/api/settings") : Promise.resolve(null)), 0, `settings-${allowDefault}`)
  const list = (models.data ?? []).map((m) => ({ ...m, label: cleanLabel(m.label) }))
  const fallback = settings.data?.model
  const defaultLabel = fallback ? list.find((m) => m.ref === fallback)?.label ?? fallback.replace(/^\w+:/, "") : undefined
  const menu = <ModelMenu value={value} onChange={onChange} models={list} allowDefault={allowDefault} defaultLabel={defaultLabel} label={label ?? "Model"} footer={footer} />
  if (!label) return menu
  const help = hint ?? (!models.data ? "Reading the models this machine offers…" : undefined)
  return (
    <div className="grid content-start gap-1.5" role="group" aria-labelledby={id}>
      <span id={id} className="text-label text-muted uppercase">{label}</span>
      {menu}
      {help && <span className="text-label text-muted">{help}</span>}
    </div>
  )
}
