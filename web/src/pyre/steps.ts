export function nextStep(value: number, steps: number, dir: 1 | -1): number {
  const next = Number.isInteger(value) ? value + dir : dir > 0 ? Math.floor(value) + 1 : Math.ceil(value) - 1
  return Math.min(steps - 1, Math.max(0, next))
}

export function stepIndex(amount: number, values: number[]): number {
  const last = values.length - 1
  if (last < 0 || !Number.isFinite(amount)) return 0
  if (amount <= values[0]!) return 0
  if (amount >= values[last]!) return last
  const i = values.findIndex((v, k) => v <= amount && amount < values[k + 1]!)
  if (i < 0) return 0
  const lo = values[i]!
  return amount === lo ? i : i + (amount - lo) / (values[i + 1]! - lo)
}
