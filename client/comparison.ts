// Trim only matching lines at the edges. Retaining the middle preserves
// moves, repeated bullets and the order of additions and removals.
export function changedLines(before: string, after: string) {
  const left = before.split('\n')
  const right = after.split('\n')
  let start = 0
  while (start < Math.min(left.length, right.length) && left[start] === right[start]) start++
  let a = left.length
  let b = right.length
  while (a > start && b > start && left[a - 1] === right[b - 1]) {
    a--
    b--
  }
  return {
    old: left.slice(start, a).join('\n'),
    value: right.slice(start, b).join('\n'),
    first: start + 1,
    count: Math.max(a, b) - start,
    compact: start > 0 || a < left.length,
  }
}

export type TextPart = { text: string; changed: boolean }

// Align words, leaving exact spaces, punctuation and line breaks in their
// original strings. Look at individual words only for a short comparison.
export function wordChanges(before: string, after: string) {
  if (!before || !after || before === after) return
  const a = Array.from(before.matchAll(/\S+/gu))
  const b = Array.from(after.matchAll(/\S+/gu))
  const rows = a.length + 1
  const cols = b.length + 1
  if (!a.length || !b.length || rows * cols > 40000) return
  const common = new Uint16Array(rows * cols)
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      const pos = i * cols + j
      common[pos] =
        a[i][0] === b[j][0] ? 1 + common[pos + cols + 1] : Math.max(common[pos + cols], common[pos + 1])
    }
  // A wholesale rewrite reads better as two plain paragraphs.
  if (!common[0] || common[0] * 3 < Math.min(a.length, b.length)) return
  const keptA = new Set<number>()
  const keptB = new Set<number>()
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    const pos = i * cols + j
    if (a[i][0] === b[j][0]) {
      keptA.add(i++)
      keptB.add(j++)
    } else if (common[pos + cols] >= common[pos + 1]) i++
    else j++
  }

  function parts(text: string, tokens: RegExpExecArray[], kept: Set<number>) {
    const pieces: TextPart[] = []
    let cursor = 0
    for (let n = 0; n < tokens.length; n++) {
      if (kept.has(n)) continue
      const start = tokens[n].index
      while (n + 1 < tokens.length && !kept.has(n + 1)) n++
      const end = tokens[n].index + tokens[n][0].length
      if (start > cursor) pieces.push({ text: text.slice(cursor, start), changed: false })
      pieces.push({ text: text.slice(start, end), changed: true })
      cursor = end
    }
    if (cursor < text.length) pieces.push({ text: text.slice(cursor), changed: false })
    return pieces
  }
  return { old: parts(before, a, keptA), value: parts(after, b, keptB) }
}
