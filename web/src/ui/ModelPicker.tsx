import { useId, type ReactNode } from "react"
import { ModelMenu } from "../pyre"
import { api, type AppSettings, type ModelOption } from "../api"
import { usePoll } from "../hooks/usePoll"

export function useModels() {
  return usePoll(() => api<ModelOption[]>("/api/models"), 0, "models")
}

export function ModelPicker({ label, value, onChange, hint, allowDefault = true, footer }: { label?: string; value: string; onChange: (ref: string) => void; hint?: string; allowDefault?: boolean; footer?: ReactNode }) {
  const id = useId()
  const models = useModels()
  const settings = usePoll(() => (allowDefault ? api<AppSettings>("/api/settings") : Promise.resolve(null)), 0, `settings-${allowDefault}`)
  const menu = <ModelMenu value={value} onChange={onChange} models={models.data ?? []} allowDefault={allowDefault} defaultLabel={settings.data?.model || undefined} label={label ?? "Model"} footer={footer} />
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
