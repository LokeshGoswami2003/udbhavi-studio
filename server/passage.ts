import { isDeepStrictEqual } from 'node:util'
import { entryKeys, withCredentials, type Resume, type Message } from '../shared/resume.ts'
import { maxSelectionLength } from '../shared/chat.ts'
import { ScopeConflict } from './agent.ts'

type Passage = {
  path: string
  original: string
  replace: (replacement: string) => Resume
  matches: (result: Resume) => boolean
}

// PDF.js inserts line breaks where a printed line wraps. Match those as
// spaces, but never join two separate bullets or change surrounding text.
export function locatePassage(
  resume: Resume,
  selection: string,
  specific?: { path: string; offset: number },
): Passage | undefined {
  const needle = selection
    .trim()
    .replace(/^[•▪●◦]\s*/, '')
    .replace(/\s+/g, ' ')
  if (!needle || selection.length > maxSelectionLength) return
  let found: Passage | undefined
  let ambiguous = false
  function scan(
    path: string,
    read: (r: Resume) => string | undefined,
    write: (r: Resume, value: string) => Resume,
  ) {
    if (specific && path !== specific.path) return
    const value = read(resume)
    if (!value || ambiguous) return
    for (const line of value.matchAll(/[^\r\n]+/g)) {
      if (specific && line.index !== specific.offset) continue
      const text = line[0].replace(/\s+/g, ' ')
      const index = text.indexOf(needle)
      if (index < 0) continue
      if (found || text.indexOf(needle, index + 1) !== -1) {
        ambiguous = true
        return
      }
      const offsets = Array.from(line[0].matchAll(/\s+|\S/g), (m) => m.index)
      const start = line.index + offsets[index]
      const end = line.index + (offsets[index + needle.length] ?? line[0].length)
      const prefix = value.slice(0, start)
      const suffix = value.slice(end)
      const replace = (replacement: string) =>
        write(structuredClone(resume), prefix + replacement + suffix)
      found = {
        path,
        original: value.slice(start, end),
        replace,
        matches(result) {
          const next = read(result)
          if (!next || !next.startsWith(prefix) || !next.endsWith(suffix)) return false
          const replacement = next.slice(prefix.length, next.length - suffix.length)
          return (
            !!replacement.trim() &&
            !/[\r\n]/.test(replacement) &&
            isDeepStrictEqual(replace(replacement), result)
          )
        },
      }
    }
  }
  for (const key of ['name', 'role', 'contact', 'summary', 'skills', 'credentials'] as const)
    scan(
      key,
      (r) => r[key],
      (r, value) => (key === 'credentials' ? withCredentials(r, value) : { ...r, [key]: value }),
    )
  for (const section of entryKeys(resume)) {
    for (const index of resume[section]!.keys()) {
      for (const key of ['title', 'subtitle', 'dates', 'details'] as const) {
        scan(
          section + '.' + index + '.' + key,
          (r) => r[section]?.[index]?.[key],
          (r, value) => {
            r[section]![index][key] = value
            return r
          },
        )
      }
    }
  }
  return ambiguous ? undefined : found
}

// A single, numbered bullet gets the same boundary as a PDF selection.
// Leave broader instructions and changes to multiple sections to the planner.
const numberedBullet =
  /^(?:(?:can you|could you|would you|please|just|only)\s+)*(?:tighten|shorten|trim|rewrite|rephrase|polish|improve|simplify|revise|reword|strengthen|condense|make)\s+(?:(?:just|only|the|my)\s+)*(?:(first|second|third|fourth|fifth|last|\d{1,2}(?:st|nd|rd|th)) (?:bullet(?: point)?|point)|(?:bullet(?: point)?|point) #?(\d{1,2}))(?: (?:under|in|at|for|of|from|on) (.{1,110}?))?(?: (?:shorter|stronger|clearer|punchier|more concise|more specific))?(?:,? please)?[.!?]*$/i
const clean = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.?!]+$/, '')

export function focusBullet(resume: Resume, text: string, history: Message[], version?: number) {
  const last = history.at(-1)
  const direct = numberedBullet.exec(text.trim())
  // A company can have two roles. If the first answer is still ambiguous,
  // remember the original instruction for the title + company follow-up.
  let start = history.length
  while (history[start - 1]?.bulletClarification && history[start - 2]?.from === 'you') start -= 2
  const previous = history[start]
  const followUp =
    !direct && last?.from === 'studio' && last.bulletClarification && previous?.from === 'you'
  const request = followUp ? previous.text : text
  const match = direct ?? (followUp ? numberedBullet.exec(request.trim()) : undefined)
  if (!match) return
  const label = clean(followUp ? text : (match[3] ?? '')).replace(
    /^(?:my |the )?(?:(?:one|job|role|position) )?(?:at |under |with )?/,
    '',
  )
  if (
    /[?!;]|\.\s|\b(?:and then|also|then|but|and (?:add|edit|fix|update|remove|rewrite|shorten|change|move))\b/i.test(
      label,
    )
  )
    return
  const ordinal = (match[1] ?? match[2]).toLowerCase()
  const position = ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(ordinal)
  const number = position >= 0 ? position + 1 : Number.parseInt(ordinal, 10)
  const all = entryKeys(resume).flatMap((section) =>
    resume[section]!.map((row, index) => ({ section, row, index })),
  )
  const range = label.match(
    /^(?:(first|second|third|last|latest|most recent|current) )?(job|role|position|experience|project)s?$/,
  )
  let candidates = all
  if (range) {
    candidates = all.filter(
      ({ section }) => section === (range[2] === 'project' ? 'projects' : 'experience'),
    )
    if (range[1] === 'current')
      candidates = candidates.filter(({ row }) => /\b(?:present|current|now)\b/i.test(row.dates))
    else if (range[1] === 'last' && range[2] !== 'project' && candidates.length > 1)
      return { question: 'Which company was that job with?', clarify: true }
    else if (range[1]) {
      const index =
        range[1] === 'last'
          ? candidates.length - 1
          : range[1] === 'second'
            ? 1
            : range[1] === 'third'
              ? 2
              : 0
      candidates = candidates.filter((_, i) => i === index)
    }
  } else if (label) {
    candidates = all.filter(({ row }) => {
      const title = clean(row.title)
      const company = clean(row.subtitle.split(/[,·—]/)[0])
      return [title, company, title + ' at ' + company].some(
        (name) => !!name && (label === name || label.replace(/ (?:role|job|project)$/, '') === name),
      )
    })
  } else candidates = all.filter(({ row }) => row.details.trim())
  if (followUp && !candidates.length && !range) return
  if (followUp && version !== undefined && last.base !== version)
    return {
      question: 'Your résumé has changed since I asked. Which bullet would you like me to edit now?',
    }
  if (candidates.length !== 1) {
    return {
      question: !candidates.length
        ? 'I couldn’t match that to an entry. Which job or project is it under?'
        : label && !range
          ? 'Which role title and company go together for that bullet?'
          : 'Which job or project is that bullet under?',
      clarify: true,
    }
  }
  const { row, index, section } = candidates[0]
  const lines = [...row.details.matchAll(/[^\r\n]+/g)].filter((line) => line[0].trim())
  const line = ordinal === 'last' ? lines.at(-1) : lines[number - 1]
  if (!line)
    return { question: 'I couldn’t find that bullet under ' + row.title + '. Which line did you mean?' }
  const passage = locatePassage(resume, line[0], {
    path: section + '.' + index + '.details',
    offset: line.index,
  })
  if (!passage)
    return { question: 'Could you highlight the part of that bullet you want to change in Preview?' }
  return { request, passage }
}

export const clarifyPassage =
  'I couldn’t match that selection to one place. Can you highlight a few more words from the same line?'

export function verifyPassage(target: Passage, next: Resume, numbered = false) {
  if (!target.matches(next))
    throw new ScopeConflict(
      'Change only the exact selected text in ' +
        target.path +
        '. Keep the surrounding words, other bullets and all formatting identical. Do not add line breaks.',
      numbered
        ? 'I left that bullet unchanged because the edit also touched another line. What should this bullet emphasize?'
        : 'I left the text as it was because the edit went beyond your selection. What would you like that phrase to say?',
    )
}

export function asksToEditPassage(text: string) {
  // An attached quote is context for a question by default.
  return /^(?:(?:please|just|only|can you|could you|would you|will you|help me|i want (?:you )?to)\s+)*(?:shorten|rewrite|tighten|edit|replace|change|correct|update|make|polish|improve|reword|simplify|rephrase|fix|trim|revise|tailor|rework|clarify|expand|condense|translate|add|emphasize|highlight|use|swap|cut)\b/i.test(
    text.trim(),
  )
}
