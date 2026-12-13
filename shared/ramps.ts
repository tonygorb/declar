// The ramp rule (D072 PRD section 3): within a group, tokens whose last path segment is a number form one ramp row, keyed by
// the segment before it (base.color.blue.0 to 9 is row "blue"). The group's other tokens are one named row in the same
// section, never dropped. Counts are the store's: each token once.

export type Ramp = { name: string; parent: string; steps: Map<number, string> }
export type Ramps = { ramps: Ramp[]; others: string[]; stepNames: number[] }

// The step: a last segment that is a number (base.color.blue.0), or a name and a number joined by a dash, as Tailwind's
// variables write a ramp (color.red-50 is row "red", step 50)
function stepOf(id: string): { parent: string; name: string; step: number } | undefined {
  const parts = id.split('.'), last = parts[parts.length - 1]
  if (/^\d+$/.test(last) && parts.length > 1) return { parent: parts.slice(0, -2).join('.'), name: parts[parts.length - 2], step: Number(last) }
  const dashed = /^(.+)-(\d+)$/.exec(last)
  return dashed ? { parent: parts.slice(0, -1).join('.'), name: dashed[1], step: Number(dashed[2]) } : undefined
}

/** Ids in their order: the ramps (each once, in first appearance), the ids that aren't steps, and every step number in use. */
export function rampsOf(ids: string[]): Ramps {
  const byKey = new Map<string, Ramp>()
  const others: string[] = []
  for (const id of ids) {
    const found = stepOf(id)
    if (!found) { others.push(id); continue }
    const key = found.parent + '\n' + found.name
    if (!byKey.has(key)) byKey.set(key, { name: found.name, parent: found.parent, steps: new Map() })
    byKey.get(key)!.steps.set(found.step, id)
  }
  // A "ramp" of one step is a single token with a number for a name: it reads as one of the others
  const ramps = [...byKey.values()].filter(ramp => { if (ramp.steps.size > 1) return true; others.push(...ramp.steps.values()); return false })
  const stepNames = [...new Set(ramps.flatMap(ramp => [...ramp.steps.keys()]))].sort((a, b) => a - b)
  return { ramps, others: ids.filter(id => others.includes(id)), stepNames }
}
