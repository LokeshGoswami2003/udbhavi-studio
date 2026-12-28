import { lists, entryKeys, sectionName, type Resume, type Entry } from './resume.ts'

type Section = ReturnType<typeof entryKeys>[number]
type Field = 'dates' | 'details' | 'subtitle'
export type ImportGap = {
  section: Section
  index: number
  label: string
  original: Entry
  field?: Field
  current?: string
  reason: string
}
const norm = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim()
const date = (value: string) => norm(value).replace(/[–—−]/g, '-').replace(/\s/g, '')
const metrics = (value: string) => value.match(/\d+(?:[.,]\d+)*%?/g) ?? []
const lines = (value: string) => value.split('\n').filter((s) => s.trim()).length

// Pair exact identities first so a repeated job title never borrows another
// employer's dates. Reordering and section moves are not deletions.
export function importGaps(before: Resume, after: Resume) {
  const gaps: ImportGap[] = []
  const rows = (r: Resume) =>
    entryKeys(r).flatMap((section) => r[section]!.map((entry, index) => ({ section, index, entry })))
  const remaining = new Set(rows(after))
  const originals = rows(before).filter((row) => row.entry.title.trim())
  const matched = new Set<(typeof originals)[number]>()
  for (const strict of [true, false]) {
    for (const row of originals) {
      if (matched.has(row)) continue
      const original = row.entry
      const sameTitle = (other: typeof row) => norm(other.entry.title) === norm(original.title)
      const sameEmployer = (other: typeof row) =>
        sameTitle(other) && norm(other.entry.subtitle) === norm(original.subtitle)
      const match = (other: typeof row) =>
        sameEmployer(other) && date(other.entry.dates) === date(original.dates)
      const pool = [...remaining]
      const candidates = strict ? pool.filter(match) : pool.filter(sameEmployer)
      if (!strict && !candidates.length && originals.filter(sameTitle).length === 1)
        candidates.push(
          ...pool.filter(sameTitle).filter((other) => !original.subtitle || !other.entry.subtitle),
        )
      if (
        !candidates.length ||
        (!strict &&
          (candidates.length !== 1 ||
            originals.filter((other) => !matched.has(other) && sameEmployer(other)).length > 1))
      )
        continue
      const target = candidates[0]
      matched.add(row)
      remaining.delete(target)
      const label = [original.title, original.subtitle].filter(Boolean).join(' · ')
      const check = (field: Field, reason: string) =>
        gaps.push({
          section: target.section,
          index: target.index,
          label,
          original,
          field,
          current: target.entry[field],
          reason,
        })
      if (original.dates && date(original.dates) !== date(target.entry.dates))
        check('dates', 'Dates differ')
      if (original.subtitle && !target.entry.subtitle)
        check('subtitle', 'Missing organization or subtitle')
      const figures = new Set(metrics(target.entry.details))
      if (metrics(original.details).some((n) => !figures.has(n)))
        check('details', 'A figure may be missing')
      else if (lines(original.details) > lines(target.entry.details)) check('details', 'Fewer details')
    }
  }
  for (const row of originals) {
    if (matched.has(row)) continue
    const { section, index, entry } = row
    gaps.push({
      section,
      index,
      original: entry,
      label: sectionName(before, section),
      reason: 'Check for a missing or renamed entry',
    })
  }
  return gaps
}

// The original document still contains the old values. Keep manually edited
// lists together, since extraction can split, combine or reorder entries.
export function keepCorrections(initial: Resume, edited: Resume, extracted: Resume) {
  const result = structuredClone(extracted)
  const kept: string[] = []
  for (const key of ['name', 'contact', 'role', 'summary', 'skills'] as const) {
    if (initial[key] !== edited[key] && result[key] !== edited[key]) {
      result[key] = edited[key]
      kept.push(key)
    }
  }
  const changed = (key: keyof Resume) => JSON.stringify(initial[key]) !== JSON.stringify(edited[key])
  if (changed('credentials') || changed('credentialLinks')) {
    result.credentials = edited.credentials
    result.credentialLinks = edited.credentialLinks
    kept.push('credentials')
  }
  for (const key of lists) {
    if (!changed(key)) continue
    Object.assign(result, { [key]: edited[key] })
    if (edited.titles?.[key]) result.titles = { ...result.titles, [key]: edited.titles[key] }
    kept.push(sectionName(edited, key))
    delete result.pageBreaks
  }
  return { result, kept }
}

export function restoreGap(resume: Resume, gap: ImportGap): Resume {
  const next = structuredClone(resume)
  const list = next[gap.section]
  if (!list) return resume
  if (gap.field) list[gap.index][gap.field] = gap.original[gap.field]
  else {
    if (list.length >= 15) return resume
    list.splice(gap.index, 0, structuredClone(gap.original))
    // Insertions move all later entry indices.
    delete next.pageBreaks
  }
  return next
}
