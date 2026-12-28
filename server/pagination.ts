// Find a bounded set of whole-entry layouts. Never reorder content or add
// pages for a preferred break. Oversize rows use the renderer's normal flow.
export function pagePlans(
  groups: { id?: string; continuation?: { height: number }; gap: number; rows: { height: number }[] }[],
  height: number,
  pages: number,
) {
  if (pages < 2 || pages > 12) return []
  const offsets = [0]
  for (const group of groups) {
    offsets.push(offsets.at(-1)! + group.gap + group.rows.reduce((n, row) => n + row.height, 0))
  }
  type Plan = { starts: string[]; fill: number[]; cost: number }
  let previous = new Map<number, Plan[]>([[0, [{ starts: [], fill: [], cost: 0 }]]])
  for (let page = 1; page <= pages; page++) {
    const next = new Map<number, Plan[]>()
    for (const [start, plans] of previous) {
      const first = groups[start]
      if (!first) continue
      for (let end = start + 1; end <= groups.length; end++) {
        const fraction =
          (offsets[end] - offsets[start] - (start ? first.gap : 0) + (first.continuation?.height ?? 0)) /
          height
        if (fraction > 0.999) break
        if ((end === groups.length) !== (page === pages)) continue
        if (fraction < (page === pages ? 0.32 : 0.5)) continue
        if (!start && !first.id && end === 1) continue
        const candidates = next.get(end) ?? []
        for (const plan of plans) {
          candidates.push({
            starts: start ? [...plan.starts, first.id!] : [],
            fill: [...plan.fill, Math.round(fraction * 100)],
            cost: plan.cost + (1 - fraction) ** 2 + (first.continuation ? 0.025 : 0),
          })
        }
        next.set(end, candidates.sort((a, b) => a.cost - b.cost).slice(0, 6))
      }
    }
    previous = next
  }
  return (previous.get(groups.length) ?? []).map(({ starts, fill }) => ({ starts, fill }))
}
