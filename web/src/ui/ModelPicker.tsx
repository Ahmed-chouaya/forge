import { Select } from "../pyre"
import { api, type ModelOption } from "../api"
import { usePoll } from "../hooks/usePoll"

export function useModels() {
  return usePoll(() => api<ModelOption[]>("/api/models"), 0, "models")
}

/** Every model the runtimes on this machine offer (Claude Code, OpenCode); "" means the App settings default. */
export function ModelPicker({ label, value, onChange, hint, allowDefault = true }: { label: string; value: string; onChange: (ref: string) => void; hint?: string; allowDefault?: boolean }) {
  const models = useModels()
  const list = models.data ?? []
  const options = [
    ...(allowDefault ? [{ value: "", label: "App default (App settings → model)" }] : []),
    ...list.map((m) => ({ value: m.ref, label: m.free ? `${m.label} · free` : m.label })),
  ]
  if (value && !list.some((m) => m.ref === value)) options.push({ value, label: `${value} (not offered on this machine now)` })
  return <Select label={label} value={value} onChange={(e) => onChange(e.target.value)} options={options} hint={hint ?? (!models.data ? "Reading the models this machine offers…" : undefined)} />
}
