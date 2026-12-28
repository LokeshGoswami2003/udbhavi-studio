import type { Resume } from '../shared/resume.ts'

/** Keep a skill label with its items, even when the label contains commas. */
export function skillGroups(value: string) {
  return value
    .trim()
    .split(/\n+|\s*[•▪■]\s*|\s+[·|;]\s*(?=[\p{L}][\p{L}\d &+,/().-]{0,80}:\s)/u)
    .map((s) => s.trim().replace(/^[-–]\s+/, ''))
    .filter(Boolean)
    .map((text) => {
      const label = text.match(/^([\p{L}][\p{L}\d &+,/().-]{0,80}:)\s+/u)?.[1] ?? ''
      return { label, value: text.slice(label.length).trim() }
    })
}

// Editing one skill must not collapse a whole set of labeled rows. Commas
// inside "AWS (EC2, S3)" belong to that skill, not to the surrounding list.
export function appendSkills(current: string, additions: string) {
  const groups = skillGroups(current)
  const split = (text: string) =>
    text
      .split(/[,;|·](?![^()]*\))/u)
      .map((s) => s.trim())
      .filter(Boolean)
  const key = (s: string) => s.toLowerCase()
  const seen = new Set(groups.flatMap((g) => split(g.value)).map(key))
  let changed = false
  for (const group of skillGroups(additions)) {
    const fresh = split(group.value).filter((term) => {
      if (seen.has(key(term))) return false
      seen.add(key(term))
      return true
    })
    if (!fresh.length) continue
    changed = true
    const label = group.label || (groups.some((g) => g.label) ? 'Other:' : '')
    const row = groups.find((g) => key(g.label) === key(label))
    if (row) row.value = [row.value, ...fresh].filter(Boolean).join(', ')
    else groups.push({ label, value: fresh.join(', ') })
  }
  return changed ? groups.map((g) => [g.label, g.value].filter(Boolean).join(' ')).join('\n') : current
}

export type Span = { text: string; bold?: boolean }
/** Select only actual figures and terms listed by the candidate. */
export function highlights(r: Resume) {
  const terms = skillGroups(r.skills)
    .flatMap((g) => g.value.split(/[,;|·](?![^()]*\))/u))
    .map((t) =>
      t
        .trim()
        .replace(/\s*\([^)]*$/, '')
        .replace(/\s*\([^()]+\)$/, ''),
    )
    .filter(
      (t) => (t.length >= 3 || /^(?:Go|R|C|AI|ML|C#|JS|TS|UX|UI)$/i.test(t)) && t.length <= 34 && !/^(and|the|other|tools|with|for|from|using)$/i.test(t),
    )
    .sort((a, b) => b.length - a.length)
    .slice(0, 70)
    .map((t) => t.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'))
  const skills = terms.length
    ? new RegExp('(?<![\\p{L}\\p{N}])(?:' + terms.join('|') + ')(?![\\p{L}\\p{N}])', 'giu')
    : undefined
  // Prefer a small set of outcomes over arbitrary matches in titles or skills.
  // Recognize paired outcomes (e.g. 420 ms to 160 ms) and Indian currency units.
  const number = String.raw`\d+(?:,\d+)*(?:\.\d+)?`
  const scale = String.raw`(?:[kmbt]|cr(?:ore)?s?|lakhs?|million|billion|thousand)`
  const units = String.raw`(?:%|[+×x]|bps|ms|seconds?|minutes?|hours?|days?|weeks?|months?|gb|tb|kb|years|users|teams|services|accounts|sites|requests|customers|stars|employees|attendees|transactions)`
  const metrics = new RegExp(
    '(?<![\\p{L}\\d])(?:[$₹£€]\\s*' +
      number +
      '(?:\\s?' +
      scale +
      ')?|' +
      number +
      '\\s?(?:' +
      units +
      '|' +
      scale +
      '))(?![\\p{L}\\d])',
    'giu',
  )
  return (text: string, summary = false): Span[] => {
    if (r.emphasis === 'Off' || text.length > 600) return [{ text }]
    const chosen = r.emphasis === 'Skills' ? skills : metrics
    const candidates = chosen ? [...text.matchAll(chosen)] : []
    const cap = r.emphasis === 'Metrics' ? 4 : summary ? 1 : 2
    const selected: { start: number; end: number }[] = []
    let total = 0
    const seen = new Set<string>()
    for (const m of candidates) {
      if (selected.length >= cap) break
      const start = m.index,
        end = start + m[0].length
      if (
        total + m[0].length > Math.max(21, text.length * 0.28) ||
        seen.has(m[0].toLowerCase()) ||
        selected.some((s) => start < s.end && end > s.start)
      )
        continue
      selected.push({ start, end })
      seen.add(m[0].toLowerCase())
      total += m[0].length
    }
    let from = 0
    const spans: Span[] = []
    for (const { start, end } of selected.sort((a, b) => a.start - b.start)) {
      if (from < start) spans.push({ text: text.slice(from, start) })
      spans.push({ text: text.slice(start, end), bold: true })
      from = end
    }
    if (from < text.length) spans.push({ text: text.slice(from) })
    return spans
  }
}

// Choose breaks for the whole paragraph, using the actual face of each
// intervening space. Prefer natural phrases to a short tail or a split unit.
export function breakSpans(
  spans: Span[],
  width: number,
  measure: (value: string, bold: boolean) => number,
  rebalance = true,
) {
  type Word = { runs: Span[]; size: number; text: string }
  const words: Word[] = []
  let current: Word | undefined
  for (const s of spans)
    for (const piece of s.text.split(/(\s+)/)) {
      if (!piece) continue
      if (/^\s/.test(piece)) {
        current = undefined
        continue
      }
      if (!current) {
        current = { runs: [], size: 0, text: '' }
        words.push(current)
      }
      current.runs.push({ text: piece, bold: s.bold })
      current.text += piece
      current.size += measure(piece, !!s.bold)
    }
  if (words.some((word) => word.size > width)) return undefined
  const spaces = words.map((word) => measure(' ', !!word.runs.at(-1)!.bold))
  const n = words.length
  const cost = new Array<number>(n + 1).fill(Infinity)
  const end = new Array<number>(n)
  cost[n] = 0
  for (let i = n - 1; i >= 0; i--) {
    let used = 0
    for (let j = i; j < n; j++) {
      used += words[j].size + (j === i ? 0 : spaces[j - 1])
      if (used > width) break
      const after = words[j + 1]?.text
      const before = words[j].text
      const fraction = used / width
      let penalty = 0
      if (!after) {
        if (i && rebalance) penalty = Math.max(0, 0.34 - fraction) ** 2 * 4 + (i === j ? 0.35 : 0)
      } else {
        penalty = rebalance ? (1 - fraction) ** 2 : 0
        if (rebalance) {
          if (/^(?:[·|&–—]|[,.;:!?)])/.test(after) || /^(?:[·|&–—]|[$€£₹])$/.test(before))
            penalty += 0.8
          if (/\d[+%]?$/.test(before) && /^(?:ms|[kmgt]?b|seconds?|minutes?|hours?|days?|years?|users?|requests?|teams?|services?|transactions?|customers?|million|billion|crore|lakh)\b/i.test(after))
            penalty += 0.55
          if (/^(?:to|a|an|the|and|or|with|from|of|for|by|on|in|at|using)$/i.test(before)) penalty += 0.014
          if (/[,.;:]$/.test(before)) penalty -= 0.008
          if (/^\((?:remote|hybrid|on-site)\)/i.test(after) || /^\d{4}[.)]?$/.test(after)) penalty += 0.1
        }
      }
      // An extra line costs more than a less elegant wrap.
      const score = 4 + penalty + cost[j + 1]
      if (score <= cost[i]) {
        cost[i] = score
        end[i] = j + 1
      }
    }
  }
  const lines: Word[][] = []
  for (let i = 0; i < n; i = end[i]) lines.push(words.slice(i, end[i]))
  return lines.map((line) => {
    const runs: Span[] = []
    for (const word of line) {
      if (runs.length) runs.at(-1)!.text += ' '
      for (const piece of word.runs) {
        const tail = runs.at(-1)
        if (tail && !!tail.bold === !!piece.bold) tail.text += piece.text
        else runs.push({ ...piece })
      }
    }
    return runs
  })
}
