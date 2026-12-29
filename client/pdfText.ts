import { entryKeys, sectionName, sectionOrder, type Resume } from '../shared/resume.ts'

export type Target = { path: string; text: string; line?: number; heading?: boolean }

// PDF.js breaks wrapped text into spans. Match only within one source line.
// Repeated fragments are deliberately left available for ordinary selection.
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/^[•▪●◦]\s*/, '').replace(/\s+/g, '')
export function textTargets(r: Resume) {
  const rows: Target[] = []
  function add(path: string, value?: string) {
    for (const [index, line] of (value?.split(/\r?\n/) ?? []).entries()) {
      const text = line.trim().replace(/^[•▪●◦]\s*/, '')
      if (text) rows.push({ path, text, line: index })
    }
  }
  for (const key of ['role','summary','skills','credentials'] as const) add(key, r[key])
  for (const section of entryKeys(r)) {
    r[section]?.forEach((entry,i) => {
      for (const field of ['title','subtitle','details'] as const)
        add([section,i,field].join('.'), entry[field])
    })
  }
  const headings: Target[] = sectionOrder(r).map(path => ({ path, text: sectionName(r, path), heading: true }))
  // PDF.js can produce hundreds of spans. Index exact lines once per proof,
  // retaining duplicate keys as ambiguous so they never fall back to a fragment.
  const exact = new Map<string, Target | undefined>()
  const indexed = [...rows, ...headings].map(row => ({ row, key: normalize(row.text) }))
  for (const { row, key } of indexed) exact.set(key, exact.has(key) ? undefined : row)
  return (value: string) => {
    const key = normalize(value.trim())
    if (!key) return
    if (exact.has(key)) return exact.get(key)
    if (key.length < 5) return
    let match: Target | undefined
    for (const item of indexed) {
      if (item.row.heading || !item.key.includes(key)) continue
      if (match) return
      match = item.row
    }
    return match
  }
}

export function changedLine(before: Resume, after: Resume) {
  const updates: Target[] = []
  const compare = (path: string, oldText = '', newText = '') => {
    if (oldText === newText) return
    const lines = oldText.split('\n')
    newText.split('\n').forEach((line, i) => {
      if (line.trim() && lines[i] !== line) updates.push({ path, text: line.trim() })
    })
  }
  compare('summary', before.summary, after.summary)
  for (const key of entryKeys(after)) {
    after[key]?.forEach((entry, i) => compare(key + '.' + i + '.details', before[key]?.[i]?.details, entry.details))
  }
  return updates.length === 1 ? updates[0] : undefined
}
