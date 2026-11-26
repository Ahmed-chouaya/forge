export type Diagnostic = { file: string; line: number; rule: string; message: string };
export type Baseline = { createdAt: string; initialTotal: number; counts: Record<string, number> };

export const keyOf = (d: Diagnostic) => `${d.file}::${d.rule}`;

export function countByKey(diags: Diagnostic[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const d of diags) counts[keyOf(d)] = (counts[keyOf(d)] ?? 0) + 1;
  return counts;
}

export const total = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

// shortcut: keyed by file+rule, so moving a violation to another file counts as new; upgrade to fingerprints if that bites.
export function compare(diags: Diagnostic[], baseline: Baseline) {
  const now = countByKey(diags);
  const grown = new Set(Object.keys(now).filter((k) => now[k] > (baseline.counts[k] ?? 0)));
  const lowered: Record<string, number> = {};
  for (const [k, n] of Object.entries(baseline.counts)) {
    const current = now[k] ?? 0;
    if (current < n) lowered[k] = current;
  }
  const next: Record<string, number> = { ...baseline.counts };
  for (const [k, n] of Object.entries(lowered)) {
    if (n === 0) delete next[k];
    else next[k] = n;
  }
  return {
    newViolations: diags.filter((d) => grown.has(keyOf(d))),
    improved: Object.keys(lowered).length > 0,
    baseline: { ...baseline, counts: next },
    debt: total(next),
  };
}
