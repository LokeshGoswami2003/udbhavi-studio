import { bareGithubUrls, contactItems, hasExactUrl, linkKey, profileLabel, safeLink } from '../shared/contact.ts'
import { composition, composeDesign } from './design.ts'
import { claimsEdit, skillClaims } from './conversation.ts'
import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import {
  applyChange,
  withCredentials,
  certificateLines,
  groupIssuers,
  entry,
  schema,
  sections,
  lists,
  entryKeys,
  customKeys,
  headingName,
  sectionKeys,
  type Change,
  type Entry,
  type Resume,
  type Reply,
  type Layout,
} from '../shared/resume.ts'

// The model only produces data. Paths are parsed into this closed vocabulary
// before mutation and the complete result must pass the normal document schema.
const contentFields = z.enum(['name', 'role', 'contact', 'summary', 'skills', 'credentials'])
const styleFields = z.enum([
  'paperSize',
  'bodySize',
  'margins',
  'headings',
  'alignment',
  'icons',
  'emphasis',
  'linkStyle',
  'linkColor',
  'lineSpacing',
  'sectionGap',
  'order',
  'compact',
  'lead',
  'template',
  'accent',
  'typeface',
])
const leaf = z.enum(['title', 'subtitle', 'details', 'dates', 'link'])
const text = z.string().trim().min(1).max(1500)
const row = entry.strict().extend({
  dates: entry.shape.dates.default(''),
  subtitle: entry.shape.subtitle.default(''),
  details: entry.shape.details.default(''),
})
const operation = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('bullet'),
      path: z.string(),
      original: z
        .string()
        .trim()
        .min(1)
        .max(4000)
        .regex(/^[^\r\n]+$/),
      value: z
        .string()
        .trim()
        .min(1)
        .max(4000)
        .regex(/^[^\r\n]+$/),
    })
    .strict(),
  z
    .object({ op: z.literal('set'), path: z.string(), value: z.union([z.string(), z.boolean()]) })
    .strict(),
  z.object({ op: z.literal('heading'), path: z.enum(sectionKeys), value: headingName }).strict(),
  z.object({ op: z.literal('transfer'), path: z.string(), value: z.enum(lists) }).strict(),
  z.object({ op: z.literal('add'), path: z.enum(lists), value: row }).strict(),
  z.object({ op: z.literal('move'), path: z.string(), value: z.number().int().nonnegative() }).strict(),
  z.object({ op: z.literal('remove'), path: z.string() }).strict(),
])
const plan = z
  .object({
    text,
    suggestion: z.string().trim().max(360).optional(),
    reviewLayout: z.boolean().optional(),
    pagePlan: z.int().nonnegative().optional(),
    edits: z.array(operation).max(80).default([]),
  })
  .strict()

const content = z
  .object({
    name: z.string(),
    role: z.string(),
    contact: z.string(),
    summary: z.string(),
    skills: z.string(),
    credentials: z.string(),
    credentialLinks: z
      .array(z.object({ text: z.string().trim().min(1).max(1800), url: z.string().max(1200) }).strict())
      .max(20),
    experience: z.array(row),
    projects: z.array(row),
    education: z.array(row),
    custom1: z.array(row),
    custom2: z.array(row),
    custom3: z.array(row),
    custom4: z.array(row),
    custom5: z.array(row),
    custom6: z.array(row),
    titles: z.partialRecord(z.enum(sectionKeys), headingName),
  })
  .partial()
  .strict()
const draft = z.object({ text, resume: content, design: composition.optional() }).strict()

export function jsonOutput(raw: string): unknown {
  // Some providers wrap a single JSON response in a code fence.
  return JSON.parse(
    raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  )
}

export class RevisionNeeded extends Error {}

// The model gets precise correction instructions. If it repeats the mistake,
// the applicant gets one actionable question without internal field paths.
export class ScopeConflict extends RevisionNeeded {
  readonly question: string
  constructor(feedback: string, question: string) {
    super(feedback)
    this.question = question
  }
}

function requireRevision(reason: string): never {
  throw new RevisionNeeded(reason)
}

// Keep editorial notes in chat. A qualifying word such as "estimated"
// belongs in the bullet, a discussion of how to interpret the edit does not.
function checkProse(value: string, original = '') {
  const commentary =
    /(?:^|[.!?]\s+)(?:this (?:figure|number|amount|metric) (?:represents|refers to|reflects|is not)|as (?:you )?requested(?=[,:])|please (?:verify|confirm|provide) (?:this|the|your)|(?:note|placeholder|editor['’]s note):\s*(?:please|verify|confirm|add|insert|replace)|(?:insert|add) (?:your |a )?(?:metric|percentage|number) here)\b/im
  if (commentary.test(value) && !commentary.test(original))
    requireRevision(
      'Keep explanations and caveats about the edit in the chat reply. Use a precise verb and the supported amount in the bullet alone. Do not turn an identified amount into a saving.',
    )
}

const numericDate =
  '\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|\\d{1,2}-\\d{1,2}-\\d{2,4}|\\d{1,2}\\.\\d{1,2}\\.\\d{4}|\\d{1,2}\\/\\d{4}'
const figurePattern = (date: string) => `(?:\\b(?:${date})\\b|\\d+(?:,\\d{3})*(?:\\.\\d+)?(?:\\s*%)?)`
const generalFigures = new RegExp(figurePattern(numericDate), 'g')
// A named month is part of a credential's expiry date. In ordinary prose
// the year stays an independent figure, e.g. "graduated in June 2025".
const namedMonth =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const dateSource = `${numericDate}|${namedMonth}\\.?[ \\t]+(?:19|20)\\d{2}`
const figureSource = figurePattern(dateSource)
const credentialFigures = new RegExp(figureSource, 'gi')
const dateToken = new RegExp(`^(?:${numericDate}|[a-z]{3}\\d{4})$`)
const expiryDate = new RegExp(
  `\\b(?:exp(?:ires?|iration)?\\.?|valid(?:\\s+(?:until|through|thru))?|renew(?:ed|al)?(?:\\s+(?:date|by|on))?)\\b[^\\n;|,]*?\\b(${dateSource})\\b`,
  'gi',
)
const normalizeFigure = (n: string) => n.replace(/[,\s]/g, '')
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function numbers(value: string) {
  return value.match(generalFigures)?.map(normalizeFigure) ?? []
}

function credentialFigure(value: string) {
  if (/^[a-z]/i.test(value)) return value.slice(0, 3).toLowerCase() + value.slice(-4)
  return normalizeFigure(value)
}

function credentialNumbers(value: string) {
  return value.match(credentialFigures)?.map(credentialFigure) ?? []
}

function figureCounts(value: string) {
  const counts = new Map<string, number>()
  for (const n of credentialNumbers(value)) counts.set(n, (counts.get(n) ?? 0) + 1)
  return counts
}

function countDiff(actual: Map<string, number>, expected: Map<string, number>) {
  const missing: string[] = []
  const extra: string[] = []
  for (const [token, count] of expected) {
    const gap = count - (actual.get(token) ?? 0)
    for (let i = 0; i < gap; i++) missing.push(token)
  }
  for (const [token, count] of actual) {
    const gap = count - (expected.get(token) ?? 0)
    for (let i = 0; i < gap; i++) extra.push(token)
  }
  return { missing, extra }
}

function credentialItems(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return []
  const parts = trimmed.includes('\n')
    ? trimmed.split('\n')
    : trimmed.includes(';')
      ? trimmed.split(';')
      : trimmed.includes('|')
        ? trimmed.split('|')
        : [trimmed]
  return parts.map((part) => part.trim()).filter(Boolean)
}

type CredentialEntry = { index: number; text: string; label: string; aliases: string[] }
type CredentialReplacement = { index: number; label: string; old: string; next: string }
type CredentialPlan = {
  active: boolean
  entries: CredentialEntry[]
  replacements: CredentialReplacement[]
  errors: string[]
  blocked: Set<string>
}

function credentialEntries(original: string): CredentialEntry[] {
  const items = credentialItems(original)
  const rawAliases = items.map((text, index) => {
    const cleaned = text.replace(/^[-*•]\s*/, '').trim()
    const prefix = cleaned
      .replace(
        /\s*(?:[—–|:]|\b(?:exp(?:ires?|iration)?\.?|valid(?:\s+(?:until|through|thru))?|renew(?:ed|al)?(?:\s+(?:date|by|on))?)\b).*$/i,
        '',
      )
      .trim()
    const label = prefix.replace(/\s+#\S+.*$/, '').trim() || prefix || cleaned
    const candidates = new Set<string>()
    for (const candidate of [
      prefix,
      label,
      prefix.replace(/\s*\([^)]*\)/g, '').trim(),
      label.replace(/\s*\([^)]*\)/g, '').trim(),
      label
        .replace(/\s*\([^)]*\)/g, '')
        .replace(/\s+(?:license|certification|certificate|cert|registration|credential)$/i, '')
        .trim(),
      ...(prefix.match(/\b[A-Z]{2,}-[A-Z0-9-]*\d[A-Z0-9-]*\b/g) ?? []),
      ...(prefix.match(/\(([^)]{2,})\)/g) ?? []).map((p) => p.slice(1, -1).trim()),
    ]) {
      const normalized = candidate.replace(/\s+/g, ' ').trim()
      if (normalized.length >= 2) candidates.add(normalized)
    }
    return { index, text, label, candidates }
  })
  return rawAliases.map(({ index, text, label, candidates }) => {
    const aliases = [...candidates]
      .filter((alias) => {
        const re = new RegExp(`(?<![a-z0-9])${escapeRegex(alias)}(?![a-z0-9])`, 'i')
        return rawAliases.filter((other) => re.test(other.text)).length === 1
      })
      .sort((a, b) => b.length - a.length)
    return { index, text, label, aliases }
  })
}

function matchEntriesInText(text: string, entries: CredentialEntry[]) {
  const matches: Array<{ entry: CredentialEntry; pos: number; len: number }> = []
  for (const entry of entries) {
    let best: { pos: number; len: number } | undefined
    for (const alias of entry.aliases) {
      const hit = new RegExp(`(?<![a-z0-9])${escapeRegex(alias)}(?![a-z0-9])`, 'i').exec(text)
      if (hit && (!best || alias.length > best.len)) best = { pos: hit.index, len: alias.length }
    }
    if (best) matches.push({ entry, ...best })
  }
  return matches.sort((a, b) => a.pos - b.pos)
}

const editActionVerb =
  /\b(?:update|renew(?:ed|al)?|change|replace|correct(?:ion)?|revise|extend(?:ed)?|fix|set|instead\s+of|rather\s+than)\b/i
const planTrigger = new RegExp(`${editActionVerb.source}|\\bnot\\s+(?:#?[A-Z]{1,4}-|#)?\\d|->|→|=>`, 'i')
const negatedAction =
  /^\s*(?:preserve|keep|leave|retain|without\s+(?:changing|altering|modifying|touching)|(?:do\s+not|don't|never)\b)|\b(?:do\s+not|don't|never|cannot|can't|avoid|without)\s+(?:\w+\s+){0,2}(?:change|update|modify|replace|alter|edit|renew|set|touch)\b/i

function extractReplacementPair(clause: string): { old?: string; next: string } | undefined {
  const idPrefix = '(?:#?[A-Z]{1,4}-|#)?'
  const pairPatterns = [
    new RegExp(
      `\\bfrom\\s+(?:exp\\.?\\s*)?${idPrefix}(${figureSource})\\s+(?:to|through|thru|until)\\s+${idPrefix}(${figureSource})`,
      'i',
    ),
    new RegExp(
      `\\breplace\\b[^.;]*?${idPrefix}(${figureSource})\\s+with\\s+${idPrefix}(${figureSource})`,
      'i',
    ),
    new RegExp(
      `\\bwas\\s+${idPrefix}(${figureSource})[,;]?\\s+(?:and\\s+is\\s+now|is\\s+now|now|to|->|→)\\s+${idPrefix}(${figureSource})`,
      'i',
    ),
    new RegExp(
      `\\bexpired?\\s+(?:on\\s+)?(${dateSource})[,;]?\\s+(?:now\\s+)?(?:renewed|expires?|valid)?\\s*(?:through|thru|until|to|on)?\\s*(${dateSource})`,
      'i',
    ),
    new RegExp(`(${figureSource})\\s*(?:->|→|=>)\\s*(${figureSource})`, 'i'),
  ]
  for (const pattern of pairPatterns) {
    const match = pattern.exec(clause)
    if (match) return { old: credentialFigure(match[1]), next: credentialFigure(match[2]) }
  }
  const reversePatterns = [
    new RegExp(
      `${idPrefix}(${figureSource})\\s+(?:instead\\s+of|rather\\s+than)\\s+${idPrefix}(${figureSource})`,
      'i',
    ),
    new RegExp(`${idPrefix}(${figureSource})\\s*,?\\s+not\\s+${idPrefix}(${figureSource})`, 'i'),
  ]
  for (const pattern of reversePatterns) {
    const match = pattern.exec(clause)
    if (match) return { old: credentialFigure(match[2]), next: credentialFigure(match[1]) }
  }
  if (!editActionVerb.test(clause)) return
  const single = new RegExp(
    `\\b(?:to|through|thru|until|expires?|exp\\.?|valid\\s+(?:through|thru|until)|as\\s+of|is\\s+now)\\s+${idPrefix}(${figureSource})`,
    'i',
  ).exec(clause)
  if (single) return { next: credentialFigure(single[1]) }
}

function buildCredentialPlan(original: string, request: string): CredentialPlan {
  const entries = credentialEntries(original)
  const empty: CredentialPlan = {
    active: false,
    entries,
    replacements: [],
    errors: [],
    blocked: new Set(),
  }
  if (!entries.length || !planTrigger.test(request)) return empty
  const clauses = request
    .split(
      /(?:\.\s+|\n+|;\s*|\b(?:and\s+(?=preserv(?:e|ing)|keep(?:ing)?|leav(?:e|ing)|retain(?:ing)?|without\b|do\s+not\b|don't\b|never\b|update|change|replace|correct|renew|set|revise|fix|extend)|but\s+|while\s+|without\s+(?:changing|altering|modifying|touching)\b)|,\s*(?=preserv(?:e|ing)|keep(?:ing)?|leav(?:e|ing)|retain(?:ing)?|without\b|do\s+not\b|don't\b|never\b|and\s+(?:preserv|keep|leav|retain|update|change|replace|correct|renew|set|revise|fix|extend)))/i,
    )
    .map((c) => c.trim())
    .filter(Boolean)
  const subclauses: string[] = []
  for (const clause of clauses) {
    // Split multi-credential "and <cred> from X to Y" clauses while keeping
    // "and preserve..." already split above.
    const parts = clause.split(
      new RegExp(`\\s+and\\s+(?=[A-Za-z][^.;]*?(?:\\bfrom\\s+${figureSource}|->|→))`, 'i'),
    )
    for (const part of parts) {
      const trimmed = part.trim()
      if (trimmed) subclauses.push(trimmed)
    }
  }
  const replacements: CredentialReplacement[] = []
  const errors: string[] = []
  const blocked = new Set<string>()
  let lastEntry: CredentialEntry | undefined
  for (const rawClause of subclauses) {
    if (negatedAction.test(rawClause)) {
      lastEntry = undefined
      continue
    }
    const clause = rawClause.replace(/\s+\b(?:except|excluding)\b.*$/i, '').trim()
    const hits = matchEntriesInText(clause, entries)
    const pair = extractReplacementPair(clause)
    if (!pair) {
      lastEntry = hits.length === 1 && !numbers(clause).length ? hits[0].entry : undefined
      continue
    }
    const targetMatches = hits.length ? hits : lastEntry ? [{ entry: lastEntry, pos: 0, len: 0 }] : []
    lastEntry = undefined
    if (targetMatches.length !== 1) continue
    const entry = targetMatches[0].entry
    const itemNumbers = credentialNumbers(entry.text)
    // Also exclude a named renewal year as evidence for other fields.
    if (/^[a-z]{3}\d{4}$/.test(pair.next)) blocked.add(pair.next.slice(-4))
    if (pair.old) {
      if (pair.old === pair.next) continue
      if (!itemNumbers.includes(pair.old)) {
        errors.push(
          `In credentials, ${pair.old} does not match ${entry.label}. Check the existing figure before replacing it.`,
        )
        blocked.add(pair.next)
        continue
      }
      replacements.push({ index: entry.index, label: entry.label, old: pair.old, next: pair.next })
      blocked.add(pair.next)
      continue
    }
    const isDate = dateToken.test(pair.next)
    if (!isDate) continue
    const itemDates = itemNumbers.filter((n) => dateToken.test(n))
    const expiryMatches = [...entry.text.matchAll(expiryDate)].map((m) => credentialFigure(m[1]))
    const candidateDates =
      /\b(?:expir|exp\.?|valid|renew)/i.test(clause) && expiryMatches.length === 1
        ? expiryMatches
        : itemDates
    if (candidateDates.length !== 1) {
      errors.push(
        candidateDates.length > 1
          ? `In credentials, ${entry.label} has multiple dates (${candidateDates.join(', ')}). Specify which date to replace.`
          : `In credentials, ${entry.label} has no existing date to replace with ${pair.next}.`,
      )
      blocked.add(pair.next)
      continue
    }
    const old = candidateDates[0]
    if (old !== pair.next) {
      replacements.push({ index: entry.index, label: entry.label, old, next: pair.next })
      blocked.add(pair.next)
    }
  }
  return {
    active: replacements.length > 0 || errors.length > 0,
    entries,
    replacements,
    errors,
    blocked,
  }
}

function checkLinksAndEmails(value: string, source: string) {
  for (const token of value.match(/\b(?:https?:\/\/|www\.)\S+|[^\s|]+@[^\s|]+/gi) ?? [])
    if (!source.includes(token.replace(/[.,;)]*$/, '')))
      requireRevision('Use only email addresses or URLs copied from the source.')
}

// Check quantities as units of evidence, including repetitions. Credential
// corrections have their own date-aware matching rules below.
const measure =
  /(?:%|\+|×|(?:ms|seconds?|minutes?|hours?|days?|weeks?|months?|years?|bps|[kmbx]|gb|tb|cr|crores?|lakhs?|million|billion)\b)/
const quantityPattern = new RegExp(
  /(?:[$£€₹]\s*|(?:USD|GBP|EUR|INR)\s+)?\d+(?:,\d{3})*(?:\.\d+)?/.source +
    '(?:\\s?' +
    measure.source +
    ')?',
  'gi',
)
const correctionCue =
  /\b(?:actually|meant|correct|correction|instead|replace|change|update|should be|it was)\b/i
const sharedUnit = new RegExp(
  /(?<![\w$£€₹.])(\d+(?:\.\d+)?)(\s*,?\s+(?:not|instead of|rather than)\s+\d+(?:\.\d+)?)/.source +
    '(\\s?' +
    measure.source +
    ')',
  'gi',
)
function expandCorrectionUnits(text: string) {
  // "5, not 4 years" supplies "5 years". Don't infer a unit from any
  // other sentence or from the proposed model output.
  return correctionCue.test(text) ? text.replace(sharedUnit, '$1$3$2$3') : text
}
const quantityKey = (token: string) =>
  normalizeFigure(token)
    .toLowerCase()
    .replace(/(second|minute|hour|day|week|month|year|crore|lakh)s$/, '$1')
function quantities(text: string) {
  const counts = new Map<string, number>()
  for (const token of text.match(quantityPattern) ?? []) {
    const key = quantityKey(token)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function stemWord(word: string) {
  if (word === 'internship' || word === 'internships') return 'intern'
  // The generic -er rule otherwise splits "volunteer" from "volunteered".
  if (/^volunteer(?:s|ed|ing)?$/.test(word)) return 'volunteer'
  if (word.length < 4 || /[+#]/.test(word)) return word
  return word
    .replace(/(?:ation|ition|ization|isation|ment|ness|ance|ence|ings?|ers?|ors?|ies|ied|ed|es|s)$/, (suffix) =>
      suffix === 'ies' || suffix === 'ied' ? 'y' : '',
    )
    .replace(/(?<=.{3})e$/, '')
}

const smallWords = new Set(['of', 'and', 'for', 'to', 'in', 'at', 'on', 'the', 'a', 'an', 'by', 'or'])
function titleCaseIfLower(value: string) {
  if (!/[a-z]/.test(value) || value !== value.toLowerCase()) return value
  const words = value.split(/\s+/)
  return words
    .map((word, idx) =>
      idx > 0 && idx < words.length - 1 && smallWords.has(word)
        ? word
        : word.replace(/^[a-z]/, (ch) => ch.toUpperCase()),
    )
    .join(' ')
}

function checkTerms(value: string, source: string, allowInflection = false) {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+(?:[+#]+)?/gu) ?? []
  const known = new Set(words(source))
  const stems = allowInflection ? new Set(words(source).map(stemWord)) : undefined
  const unsupported = words(value.replace(/(?:^|\n)[^:\n]{1,40}:\s+/g, ' ')).filter(
    (w) =>
      !known.has(w) &&
      !(stems && w.length >= 3 && stems.has(stemWord(w))) &&
      !['and', 'with', 'of', 'the', 'in', 'for'].includes(w),
  )
  if (unsupported.length)
    requireRevision(
      'Use only supplied skills, titles and organization names. Unsupported: ' +
        [...new Set(unsupported)].slice(0, 6).join(', ') +
        '.',
    )
}

const skillLabels =
  /^(?:(?:technical|core|soft|hard|other|programming|development|design|additional|relevant|professional|cloud|data|web|spoken|communication) )?(?:skills|languages|frameworks|libraries|databases|tools|platforms|technologies|infrastructure|methodologies|methods|systems|certifications|concepts|competencies|expertise|analytics|design|research|testing|development|backend|frontend|cloud|other)$/i

function checkSkills(value: string, source: string, allowInflection = false) {
  // Treat language suffixes and dotted names as part of the skill. Knowing C
  // does not imply C++, and "node" plus "js" is not evidence of Node.js.
  const tokens = (s: string) =>
    s.toLowerCase().match(/\.?[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*(?:[+#]+)?/gu) ?? []
  const known = new Set(tokens(source))
  const stems = allowInflection
    ? new Set(tokens(source).filter((t) => !/[.+#]/.test(t)).map(stemWord))
    : undefined
  const body = value.replace(/^(.*?):\s+/gm, (raw, label: string) =>
    skillLabels.test(label.trim()) ? '' : raw,
  )
  const unsupported = tokens(body).filter(
    (t) =>
      !known.has(t) &&
      !(stems && t.length >= 3 && !/[.+#]/.test(t) && stems.has(stemWord(t))) &&
      !['and', 'with', 'of', 'the', 'in', 'for'].includes(t),
  )
  if (unsupported.length)
    throw new ScopeConflict(
      'Use only supplied skills. Unsupported: ' +
        [...new Set(unsupported)].slice(0, 6).join(', ') +
        '. Do not treat a question, denial, job requirement or your own suggestion as evidence. Ask for an example with empty edits if needed.',
      'I left your skills unchanged. Which tool have you used, and what did you do with it?',
    )
}

// Job goals and requests to omit a detail can guide the coach, but cannot
// substantiate a qualification or a previous title.
function workEvidence(notes: string) {
  return skillClaims(notes
    .replace(/\b(?:want(?:ing)? (?:to )?|looking (?:to |for )|applying (?:to |for )|seeking |target(?: role)?[: ]+|aiming (?:to |for ))[^.!?;\n]*/gi, ' ')
    .replace(/\b(?:don['’]?t|do not|never|haven['’]?t|have not|no experience (?:with|in))\s+[^.!?;\n]*/gi, ' '))
}

// Keep negative instructions out of the evidence even when another clause
// mentions the same topic. Never echo private exclusions in review warnings.
function exclusions(text: string) {
  const blocked = new Set<string>()
  const requests = /\b(?:leave (?:out )?|omit |exclude |keep (?:private )?|(?:don['’]?t|do not|never) (?:include|mention|list|add|show) |(?:have )?no (?:experience (?:with|in)|knowledge of) |never (?:used|worked with) |(?:haven['’]?t|have not|didn['’]?t) (?:used?|worked? with) )([^.!?;\n]{1,120})/gi
  for (const [all, words] of text.matchAll(requests)) {
    if (/^(?:leave|keep) /i.test(all) && !/\b(?:off|out|private|confidential|unmentioned)\b/i.test(all)) continue
    const subject = words.split(/\b(?:out|off|private|confidential|but|however|from|on (?:my|the)|and (?:please|don|do|I))\b/i)[0]
    for (const word of subject.toLowerCase().match(/[\p{L}\p{N}]+[+#]*/gu) ?? []) {
      if (!/^(?:a|an|i|my|the|our|any|that|this|or|and|stuff|details?|information|about|to|with|of|it|please|in|for|resume|résumé|cv|experience|work|skills?|reason)$/.test(word))
        blocked.add(stemWord(word))
    }
  }
  if (blocked.has('family')) for (const word of ['family','caregiver','caregiving','parent','child','children','relative']) blocked.add(stemWord(word))
  return (value: string) => (value.toLowerCase().match(/[\p{L}\p{N}]+[+#]*/gu) ?? []).some(w => blocked.has(stemWord(w)))
}

const relativeDate = /\b(?:(?:last|this|next) (?:year|month|summer|winter|spring|fall|autumn|semester)|(?:a|one|two|\d+) (?:years?|months?) ago)\b/i

function checkDuties(value: string, source: string) {
  for (const claim of [
    /\b(?:supervis\w*|oversaw|oversee\w*|managed (?:a |the )?(?:team|department|staff))\b/i,
    /\b(?:approv\w*|authori[sz]\w*|sign(?:ed)? off)\b/i,
    /\bpayroll\b/i, /\b(?:hired|recruited|recruitment|hiring)\b/i,
    /\b(?:budget(?:s|ing)?|purchasing|procurement)\b/i,
    /\b(?:audited|auditing|audits?)\b/i,
  ]) if (claim.test(value) && !claim.test(source)) requireRevision('Keep only responsibilities the applicant described.')
}

const namedTools = /\b(?:excel|powerpoint|zoho|cobol|salesforce|zendesk|jira|tableau|power bi|sap|quickbooks|shopify|slack|figma|python|javascript|typescript|react|angular|docker|kubernetes|kafka|mysql|postgresql|aws|azure|gcp|sql|terraform|openai|chatgpt|google sheets|microsoft office)\b/gi
function checkTools(value: string, source: string) {
  const names = [
    ...(value.match(namedTools) ?? []),
    ...Array.from(value.matchAll(/\b(?:[Uu]sed|[Ii]mplemented|[Dd]eployed|[Ll]earned|[Oo]perated|[Aa]dministered)\s+([A-Z][a-zA-Z0-9.+#-]{2,})/g), m => m[1]),
    ...(value.match(/\b[A-Z]{3,}\b/g) ?? []).filter(w => !/^(?:THE|AND|FOR|WITH|FROM|PRESENT|USD|INR|GBP|EUR|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)$/.test(w)),
    ...(value.match(/\b[A-Z][a-z]+[A-Z][a-zA-Z]*\b/g) ?? []),
    ...Array.from(value.matchAll(/\b(?:using|via|with|in|on)\s+([A-Z][a-zA-Z0-9.+#-]{2,})/g), m => m[1]),
  ]
  if (!names.length) return
  try {
    checkTerms(names.join(' '), source)
  } catch (error) {
    if (!(error instanceof RevisionNeeded)) throw error
    const detail = error.message.match(/Unsupported:\s*([^.]+)\./i)?.[1]
    const shown = detail
      ?.split(/,\s*/)
      .map((item) => names.find((n) => n.toLowerCase() === item.toLowerCase()) ?? item)
      .join(', ')
    throw new ScopeConflict(
      'Remove unsupported tools. Only name tools the applicant has used.',
      shown
        ? 'I didn’t add ' + shown + ' because it isn’t in your résumé.'
        : 'I left out a tool I couldn’t find in your résumé.',
    )
  }
}

function checkEmployment(item: Entry, source: string, chat = false, allowInflection = false) {
  // A chat update may correct spelling ("system analyse" → "Systems Analyst").
  // A title explicitly tied to the employer still takes precedence over a goal.
  if (!chat) checkTerms(item.title + ' ' + item.subtitle, source, allowInflection)
  const company = item.subtitle.split(/\s+[|·–—]\s+/)[0].trim().toLowerCase()
  if (!company) return
  const clauses = source.toLowerCase().split(/[\n;]|(?<=[.!?])\s+/)
  const held = clauses.filter(line => line.includes(company) && /\b(?:worked as|was|employed as|served as) (?:an? )?.+ (?:at|for|with) /.test(line))
  if (held.length) checkTerms(item.title, held.join(' '), allowInflection)
}

function checkEvidence(
  value: string,
  source: string,
  original = '',
  field = 'this field',
  blocked?: Set<string>,
) {
  const retained = new Set(numbers(value))
  const originalNumbers = numbers(original)
  const originalSet = new Set(originalNumbers)
  const missing = [...new Set(originalNumbers.filter((n) => !retained.has(n)))]
  if (missing.length)
    requireRevision(
      `In ${field}, keep these missing figures or dates: ${missing.join(', ')}. Preserve units or leave that field unchanged.`,
    )
  const allowed = new Set(numbers(source))
  const unsupported = [
    ...new Set(
      numbers(value).filter((n) => !allowed.has(n) || (blocked?.has(n) && !originalSet.has(n))),
    ),
  ]
  if (unsupported.length)
    requireRevision(
      `In ${field}, remove unsupported numbers or dates: ${unsupported.join(', ')}. Preserve the source figures and units exactly.`,
    )
  const amounts = quantities(value)
  if (
    countDiff(amounts, quantities(original)).missing.length ||
    // The same year can appear at both ends of a date range.
    countDiff(amounts, quantities(source)).extra.some((n) => !/^(?:19|20)\d{2}$/.test(n))
  )
    requireRevision('Keep the original figures, currency, units and number of occurrences.')
  for (const claim of [
    /\b(?:led|leading|spearheaded|directed|owned|managed)\b/i,
    /\b(?:saved|recovered|realized)\b/i,
    /\b(?:certified|licensed)\b/i,
  ]) {
    if (claim.test(value) && !claim.test(source))
      requireRevision('Do not increase ownership or claim unsupported outcomes or qualifications.')
  }
  checkLinksAndEmails(value, source)
}

function checkCredentialCorrection(
  value: string,
  source: string,
  original: string,
  plan: CredentialPlan,
) {
  if (value === original) {
    checkLinksAndEmails(value, source)
    return
  }
  if (plan.errors.length) requireRevision(plan.errors.join(' '))
  const summary = plan.replacements
    .map((item) => `${item.label} (${item.old} → ${item.next})`)
    .join(', ')
  const expected = figureCounts(original)
  for (const item of plan.replacements) {
    const current = expected.get(item.old) ?? 0
    if (current < 1)
      requireRevision(
        `In credentials, ${item.old} does not match ${item.label}. Check the existing figure before replacing it.`,
      )
    if (current === 1) expected.delete(item.old)
    else expected.set(item.old, current - 1)
    expected.set(item.next, (expected.get(item.next) ?? 0) + 1)
  }
  const actual = figureCounts(value)
  const totalDiff = countDiff(actual, expected)
  if (totalDiff.extra.length || totalDiff.missing.length) {
    const parts = [
      totalDiff.extra.length
        ? `remove unsupported numbers or dates: ${[...new Set(totalDiff.extra)].join(', ')}.`
        : '',
      totalDiff.missing.length
        ? `keep these missing figures or dates: ${[...new Set(totalDiff.missing)].join(', ')}.`
        : '',
      `Only change ${summary}.`,
    ].filter(Boolean)
    requireRevision(`In credentials, ${parts.join(' ')}`)
  }
  let proposedItems = credentialItems(value)
  if (proposedItems.length < plan.entries.length && plan.entries.length > 1)
    proposedItems = value
      .split(/[;\n|]+/)
      .map((part) => part.trim())
      .filter(Boolean)
  const used = new Set<number>()
  for (const entry of plan.entries) {
    const matches = proposedItems
      .map((text, idx) => ({ text, idx }))
      .filter(
        ({ text, idx }) =>
          !used.has(idx) &&
          matchEntriesInText(text, plan.entries).some((m) => m.entry.index === entry.index),
      )
    if (matches.length !== 1)
      requireRevision(
        `In credentials, keep ${entry.label} intact and clearly labeled so only ${summary} changes.`,
      )
    const matched = matches[0]
    used.add(matched.idx)
    const itemExpected = figureCounts(entry.text)
    const itemReplacements = plan.replacements.filter((r) => r.index === entry.index)
    for (const r of itemReplacements) {
      const current = itemExpected.get(r.old) ?? 0
      if (current === 1) itemExpected.delete(r.old)
      else if (current > 1) itemExpected.set(r.old, current - 1)
      itemExpected.set(r.next, (itemExpected.get(r.next) ?? 0) + 1)
    }
    const itemDiff = countDiff(figureCounts(matched.text), itemExpected)
    if (itemDiff.missing.length || itemDiff.extra.length) {
      const parts = [
        itemReplacements.length
          ? `for ${entry.label}, only change ${itemReplacements.map((r) => `${r.old} → ${r.next}`).join(', ')}.`
          : `do not change ${entry.label}.`,
        itemDiff.extra.length
          ? `Remove unsupported numbers or dates: ${[...new Set(itemDiff.extra)].join(', ')}.`
          : '',
        itemDiff.missing.length ? `Keep: ${[...new Set(itemDiff.missing)].join(', ')}.` : '',
      ].filter(Boolean)
      requireRevision(`In credentials, ${parts.join(' ')}`)
    }
  }
  checkLinksAndEmails(value, source)
}

function checkLink(link: string | undefined, source: string) {
  if (!link) return
  if (!safeLink(link)) requireRevision('Use a valid URL.')
  if (!hasExactUrl(source, link) && !hasExactUrl(bareGithubUrls(source).join('\n'), link))
    requireRevision('Use the exact supplied public URL for a link, or omit the link.')
}

function checkIdentity(value: string, source: string) {
  const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const visible = normalize(source)
  for (const part of value.split(/[|\n]/)) {
    if (!visible.includes(normalize(part)))
      requireRevision(
        'Copy names and contact details verbatim from user-provided text. Split contact items with |.',
      )
  }
}

// Kimi only sees the details supplied in the request. Merge those into
// the private header without replacing a second phone number or link.
function mergeContact(saved: string, value: string, instruction: string) {
  const items = contactItems(saved)
  const add = /\b(?:add|append|include|also list|second|another|extra)\b/i.test(instruction)
  const cityEdit = /\b(?:city|location|based in|moved to)\b/i.test(instruction)
  const contactEdit = /\b(?:change|replace|update|correct|set)\b[^.!?\n]{0,28}\bcontact\b/i.test(
    instruction,
  )
  const kind = (item: string) => {
    if (item.includes('@')) return 'email'
    if (/^\+?[\d\s().-]{7,}$/.test(item)) return 'phone'
    const domain = item.match(/^(?:https?:\/\/)?(?:www\.)?([\w.-]+\.\w+)(?:\/|$)/i)?.[1]
    if (domain) return domain.toLowerCase()
    if ((cityEdit || contactEdit) && /^[\p{L}][\p{L} .’'-]+,\s*[\p{L}][\p{L} .’'-]+$/u.test(item))
      return 'location'
    if (
      cityEdit &&
      /^[\p{L}][\p{L} .’'-]+$/u.test(item) &&
      !/^(?:remote|hybrid|open to|available)\b/i.test(item)
    )
      return 'location'
  }
  for (const part of contactItems(value)) {
    if (items.includes(part)) continue
    const key = kind(part)
    const matches = key && !add ? items.flatMap((s, i) => (kind(s) === key ? [i] : [])) : []
    const named = matches.filter((i) => instruction.toLowerCase().includes(items[i].toLowerCase()))
    const candidates = named.length ? named : matches
    if (candidates.length > 1)
      requireRevision('Ask which existing contact item to replace, or ask the applicant to use Edit.')
    if (!candidates.length) items.push(part)
    else items[candidates[0]] = part
  }
  return items.join(' | ')
}

export function documentChange(next: Resume): Change {
  return { field: 'document', value: JSON.stringify(schema.parse(next)) }
}

// A coaching turn can return only one sentence. The target and mutation
// are chosen by the application. Examples and other entries are never evidence.
export function compileCoachedLine(raw: string, original: string, answer: string) {
  const { line } = z
    .object({
      line: z
        .string()
        .trim()
        .min(3)
        .max(480)
        .regex(/^[^\n\r]+$/),
    })
    .strict()
    .parse(jsonOutput(raw))
  const evidence = [original, answer].join(' ')
  checkProse(line, original)
  checkEvidence(line, evidence, evidence, 'this answer')
  const quantities = (s: string) =>
    [
      ...new Set(
        (
          s.match(
            /(?:[$£€₹]\s*)?\d+(?:[.,]\d+)*(?:\s?(?:%|\+|×|ms\b|seconds?\b|minutes?\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b|bps\b|[kmb]\b))?/gi,
          ) ?? []
        ).map(normalizeFigure),
      ),
    ].sort()
  if (!isDeepStrictEqual(quantities(evidence), quantities(line)))
    requireRevision(
      'Preserve the exact figures, units and qualifiers. Do not convert a count to a percentage.',
    )
  if (/^(?:[-*•]|here is|please|i suggest)|\?\s*$|\*\*|\[(?:insert|add|your|metric)/i.test(line))
    requireRevision('Return only the finished sentence. No markup, questions, placeholders or advice.')
  return line
}

// Shortening from Layout review deliberately gives the model only one line.
// The server, not the model, chooses which entry and line it can replace.
export function compileBullet(raw: string, original: string) {
  const parsed = z
    .object({ bullet: z.string().trim().min(1) })
    .strict()
    .parse(jsonOutput(raw))
  const bullet = parsed.bullet.replace(/^[•●▪◦\-–]\s+/, '')
  if (!bullet || bullet.length >= original.length || /[\r\n]/.test(bullet))
    requireRevision(
      'The replacement needs to be shorter than the original. Use one line of around 18 words, preserving the key action, method and numbers.',
    )
  checkProse(bullet, original)
  checkEvidence(bullet, original, original, 'this bullet')
  const quantities = (text: string) =>
    (
      text.match(
        /(?:[$£€₹]\s*)?\d+(?:[.,]\d+)*(?:\s?(?:%|\+|×|ms\b|seconds?\b|minutes?\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b|bps\b|[kmb]\b))?/gi,
      ) ?? []
    )
      .map(normalizeFigure)
      .sort()
  if (!isDeepStrictEqual(quantities(original), quantities(bullet)))
    requireRevision('Keep every figure, qualifier, currency and unit from the original bullet.')
  return bullet
}

function setChange(path: string, value: string): Change | undefined {
  if (path === 'summary' || path === 'skills' || path === 'role') return { field: path, value }
  const style = styleFields.safeParse(path)
  if (style.success) return { field: style.data, value }
  const match = path.match(/^(experience|projects)\.(\d+)\.details$/)
  if (match)
    return {
      field: match[1] === 'projects' ? 'projectDetails' : 'details',
      value,
      index: Number(match[2]),
    }
}

// A correction may replace a figure, but it cannot silently drop neighboring
// figures or borrow a new number from some other job.
function retainedEvidence(original: string | undefined, value: string, instruction: string) {
  if (!original || !correctionCue.test(instruction)) return original
  const keys = (s: string) => (s.match(quantityPattern) ?? []).map(quantityKey)
  const before = keys(original)
  const after = keys(value)
  if (before.length !== after.length) return original
  const supplied = keys(expandCorrectionUnits(instruction))
  const unit = (token: string) => token.replace(/\d+(?:\.\d+)?/, '')
  let cursor = 0
  for (const [index, old] of before.entries()) {
    const next = after[index]
    if (old === next) continue
    // Pair each replacement with one explicitly supplied figure, in order.
    // This also protects the other end of a range and neighboring counts.
    const match = supplied.indexOf(next, cursor)
    if (match < 0 || unit(old) !== unit(next)) return original
    cursor = match + 1
  }
  let index = 0
  return original.replace(quantityPattern, (token) =>
    quantityKey(token) === after[index++] ? token : '',
  )
}

// Match the object of the deletion verb against the saved rows. A role
// mentioned as context ("delete a bullet at Forma") isn't itself the target.
function namedRemovalTargets(r: Resume, instruction: string, takeOff?: string) {
  const rows = entryKeys(r).flatMap((section) => r[section]!.map((item) => ({ section, item })))
  const targets = new Set<Entry>()
  const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')
  const clauses = takeOff
    ? [normalize(takeOff)]
    : Array.from(
        instruction.matchAll(/\b(?:remove|delete|drop|omit|discard)\s+(?:(?:my|the|this|entire)\s+)*/gi),
        (match) => normalize(instruction.slice(match.index + match[0].length)),
      )
  for (const clause of clauses) {
    const matches = rows.filter(({ section, item }) => {
      const names = [item.title, item.subtitle.split(/[,·—]/)[0]].map(normalize)
      const kind =
        section === 'experience'
          ? '(?:job|role|position|experience)'
          : section === 'projects'
            ? 'project'
            : section === 'education'
              ? '(?:degree|education)'
              : 'entry'
      const prefix = new RegExp('^' + kind + '(?: entry)? (?:at |for |named |called )?')
      const tail = new RegExp(
        '^(?: ' +
          kind +
          ')?(?: entry)?(?: from (?:my |the )?(?:resume|résumé|cv))?(?: please)?(?:$|[.!?,;]| and | then )',
      )
      return names.some((name) => {
        if (name.length < 3) return false
        if (takeOff) return name === clause
        return [clause, clause.replace(prefix, '')].some(
          (object) => object.startsWith(name) && tail.test(object.slice(name.length)),
        )
      })
    })
    if (matches.length === 1) targets.add(matches[0].item)
  }
  return targets
}

// Each path is evaluated against the result of the previous operation. All
// operations are atomic from the caller's perspective, including move/remove.
export function compileEdits(
  raw: string,
  r: Resume,
  userText: string,
  request: string,
  tailoring = false,
  layout?: Layout,
  groundTerms = tailoring,
): Reply & { reviewLayout?: boolean; preferredStarts?: string[] } {
  const response = plan.parse(jsonOutput(raw))
  const { edits, suggestion, pagePlan } = response
  // An index can refer to a different break once margins change. Carry only
  // the requested boundary, never the old plan's measurements or index.
  const preferredStarts =
    pagePlan !== undefined &&
    edits.length &&
    edits.every(
      (edit) =>
        edit.op === 'set' && ['margins', 'bodySize', 'sectionGap', 'lineSpacing'].includes(edit.path),
    )
      ? layout?.pagePlans?.[pagePlan]?.starts
      : undefined
  const review = {
    ...(response.reviewLayout && { reviewLayout: true }),
    ...(preferredStarts && { preferredStarts }),
  }
  const text =
    suggestion && !response.text.includes('?') && !response.text.includes(suggestion)
      ? response.text + '\n\n' + suggestion
      : response.text
  if (!edits.length && pagePlan !== undefined) {
    const choice = layout?.pagePlans?.[pagePlan]
    if (!choice) requireRevision('Choose a zero-based index from layout.pagePlans or omit pagePlan.')
    if ((layout?.pageStarts ?? r.pageBreaks)?.join() === choice.starts.join())
      return { text: claimsEdit(text) ? 'Your PDF already uses that page break.' : text }
    return { text, ...review, change: documentChange({ ...r, pageBreaks: choice.starts }) }
  }
  if (!edits.length) {
    if (claimsEdit(response.text))
      throw new ScopeConflict(
        'The reply says you made a change but there are no edits. Supply the requested operations, or answer without claiming a change.',
        'I couldn’t save a change from that request. What would you like the new wording to say?',
      )
    return { text, ...review }
  }
  let next = structuredClone(r)
  let single: Change | undefined
  let fewerBullets = false
  // "Cut the summary" permits clearing that field. "Cut the summary to
  // two lines" only asks for a rewrite. Neither authorizes dropping a role.
  const instruction = request.split('\nSelected PDF text:')[0]
  if (instruction && userText.endsWith(instruction))
    userText = userText.slice(0, -instruction.length) + expandCorrectionUnits(instruction)
  const summaryRemoval =
    /\b(?:cut(?: out)?|drop|remove|delete|omit|clear|take out|exclude|discard)\s+(?:(?:the|my|this|any|entire|redundant|repetitive|unnecessary|professional|career)\s+)*(?:summary|objective|profile)\b(?=(?: section)?(?: entirely| completely| altogether| for now| from (?:my|the) (?:resume|résumé|cv))?(?: please)?\s*(?:[.!?,;]|$|and\b|then\b|but\b))/i
  const clearSummary =
    summaryRemoval.test(instruction) &&
    !/\b(?:never|don['’]t|do not|must not|avoid|without)\s+(?:\w+\s+){0,2}?(?:cut|remove|delete|drop|clear|omit|take out|exclude|discard)\b/i.test(
      instruction,
    )
  // A prohibition such as "do not remove any metrics" does not grant
  // permission to remove an entry or to lose its supporting evidence.
  const rest = instruction
    .replace(summaryRemoval, '')
    .replace(
      /\b(?:never|don['’]t|do not|must not|cannot|can['’]t|avoid|without)\s+(?:\w+\s+){0,2}?(?:remove|drop|delete|omit|clear|cut out|take out|exclude|discard|replace|adjust|correct|redact|anonymize)\b/gi,
      '',
    )
  const credentialPlan = buildCredentialPlan(r.credentials ?? '', instruction)
  // A request to remove filler or passive voice never authorizes removal
  // of a row. Only resolve an explicit, unambiguous row in the saved draft.
  const removal = rest.match(
    /\b(?:remove|delete|drop|omit|discard)\s+(?:(?:my|the)\s+)?(?:(first|second|third|last|previous)\s+)?(project|job|role|experience|education)(?:\s+entry)?(?=\s*(?:[.!?,;]|$|and\b))/i,
  )
  let removable: Resume['projects'][number] | undefined
  const takeOff = instruction
    .trim()
    .match(
      /^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?take\s+(?:the |my )?(.+?)\s+off\s+(?:my |the )?(?:resume|résumé|cv)(?:\s+please)?[.!?]*$/i,
    )?.[1]
    .toLowerCase()
  const removedLabels: string[] = []
  const namedTargets =
    !removal && edits.some((edit) => edit.op === 'remove')
      ? namedRemovalTargets(r, rest, takeOff)
      : new Set<Entry>()
  let removalSection: string | undefined
  if (removal) {
    const list =
      r[
        /project/i.test(removal[2])
          ? 'projects'
          : /education/i.test(removal[2])
            ? 'education'
            : 'experience'
      ]
    const position = ['first', 'second', 'third'].indexOf(removal[1]?.toLowerCase())
    const index =
      position >= 0
        ? position
        : /^last$/i.test(removal[1])
          ? list.length - 1
          : list.length === 1
            ? 0
            : -1
    if (index >= 0) {
      removable = list[index]
      removalSection =
        list === r.projects ? 'projects' : list === r.education ? 'education' : 'experience'
    }
  }
  const savedContent = [
    r.summary,
    r.role,
    r.skills,
    r.credentials,
    ...entryKeys(r).flatMap((s) => r[s]!.flatMap((e) => [e.title, e.subtitle, e.details, e.dates])),
  ].join('\n')
  const source = [savedContent, userText, ...bareGithubUrls(userText)].join('\n')
  const excluded = exclusions(userText)
  const experienceSource = savedContent + '\n' + workEvidence(userText)
  // Resolve the template before applying overrides. Keep content operations
  // in their original order so move and transfer indices remain valid.
  const switches = edits.filter((e) => e.op === 'set' && e.path === 'template')
  if (switches.length > 1) requireRevision('Choose one template per request.')
  if (switches.length) edits.unshift(...edits.splice(edits.indexOf(switches[0]), 1))
  for (const edit of edits) {
    if (edit.op === 'heading') {
      next.titles = { ...next.titles, [edit.path]: edit.value }
      for (const key of customKeys) if (edit.path === key) next[key] ??= []
      continue
    }
    if (edit.op === 'add') {
      if (edit.path === 'experience') checkEmployment(edit.value, experienceSource, true)
      checkTools(edit.value.details, experienceSource)
      if (!edit.value.title.trim()) requireRevision('Include a title for each new entry.')
      if (groundTerms) checkTerms(edit.value.title + ' ' + edit.value.subtitle, source)
      checkProse(edit.value.details)
      checkLink(edit.value.link, userText)
      for (const target of edit.value.extraLinks ?? []) checkLink(target, userText)
      checkEvidence(
        [edit.value.title, edit.value.subtitle, edit.value.dates, edit.value.details].join('\n'),
        source,
        '',
        `${edit.path} entry`,
        credentialPlan.blocked,
      )
      const destination = next[edit.path]
      if (!destination) requireRevision('Create the custom heading before adding entries.')
      destination.push(edit.value)
      continue
    }
    const path = edit.path
    if (edit.op === 'set') {
      const value =
        typeof edit.value === 'boolean' ? (edit.value ? 'Compact' : 'Regular') : edit.value.trim()
      if (typeof edit.value === 'boolean' && path !== 'compact')
        requireRevision('Use a string value for every field except compact.')
      if (!value && !(path === 'summary' && clearSummary))
        requireRevision('Do not empty an existing field unless the user asks for removal.')
      single = setChange(path, value)
      if (styleFields.safeParse(path).success && single) {
        if (path === 'compact' && !['Compact', 'Regular'].includes(value))
          requireRevision('Set compact to true or false.')
        next = applyChange(next, single)
        continue
      }
      const key = contentFields.safeParse(path)
      if (key.success) {
        const field = key.data
        if (field === 'summary' || field === 'credentials') {
          checkProse(value, r[field])
          checkTools(value, experienceSource)
        }
        if (field === 'name' || field === 'contact') {
          checkIdentity(value, instruction)
          // Hidden contact items must survive a change to one email, phone or profile.
          if (field === 'contact' && r.contact) {
            next.contact = mergeContact(next.contact, value, instruction)
            continue
          }
        } else if (field === 'credentials' && credentialPlan.active) {
          checkCredentialCorrection(value, source, r[field] ?? '', credentialPlan)
        } else {
          checkEvidence(
            value,
            source,
            field === 'summary' && clearSummary && !value
              ? ''
              : tailoring || field === 'credentials'
                ? r[field]
                : retainedEvidence(r[field], value, instruction),
            field,
            credentialPlan.blocked,
          )
        }
        if (field === 'skills' && value !== r.skills)
          checkSkills(value, savedContent + '\n' + skillClaims(userText), true)
        if (groundTerms && field === 'role') checkTerms(value, source)
        if (field === 'credentials') next = withCredentials(next, value)
        else next[field] = value
        continue
      }
    }
    const match = /^(experience|projects|education|custom[1-6])\.(0|[1-9]\d?)(?:\.([a-z]+))?$/.exec(path)
    if (!match) requireRevision('Use an allowed field or a zero-based dotted entry path.')
    const list = next[z.enum(lists).parse(match[1])]
    if (!list) requireRevision('The specified section does not exist.')
    const index = Number(match[2])
    const item = list[index]
    if (!item) requireRevision('This entry does not exist. Use add to append a new entry.')
    if (edit.op === 'bullet') {
      const lines = item.details.split('\n')
      const matches = lines.flatMap((line, i) => (line.trim() === edit.original ? [i] : []))
      if (match[3] !== 'details' || matches.length !== 1)
        requireRevision('Use the exact original text of one unique bullet in this entry’s details.')
      checkProse(edit.value, edit.original)
      checkTools(edit.value, experienceSource)
      checkEvidence(
        edit.value,
        [item.title, item.dates, item.subtitle, edit.original, userText].join('\n'),
        tailoring ? edit.original : retainedEvidence(edit.original, edit.value, instruction),
        path,
        credentialPlan.blocked,
      )
      lines[matches[0]] = edit.value
      item.details = lines.join('\n')
      single = setChange(path, item.details)
      continue
    }
    if (edit.op === 'set') {
      const field = leaf.parse(match[3])
      const value = String(edit.value).trim()
      if (field === 'details') {
        checkTools(value, experienceSource)
        checkProse(value, item.details)
        const count = (s: string) =>
          new Set(
            s
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
          ).size
        if (count(value) < count(item.details)) fewerBullets = true
      }
      if (field === 'link') checkLink(value, userText)
      else
        checkEvidence(
          value,
          [item.title, item.dates, item.subtitle, item.details, userText].join('\n'),
          tailoring
            ? item[field]
            : field === 'dates'
              ? ''
              : retainedEvidence(item[field], value, instruction),
          `${match[1]}.${index}.${field}`,
          credentialPlan.blocked,
        )
      if (groundTerms && (field === 'title' || field === 'subtitle')) checkTerms(value, source)
      item[field] = value
    } else {
      if (match[3]) requireRevision('Move and remove require the path of a whole row.')
      if (edit.op === 'transfer') {
        const destination = next[edit.value]
        if (!destination || list === destination)
          requireRevision('Transfer requires a different existing list. Create a heading first.')
        destination.push(...list.splice(index, 1))
      } else if (edit.op === 'remove') {
        const named = [...namedTargets].find((target) => isDeepStrictEqual(target, item))
        if (named) namedTargets.delete(named)
        else if (match[1] !== removalSection || !isDeepStrictEqual(item, removable))
          throw new ScopeConflict(
            'Do not delete entries unless explicitly asked. Keep the named role or project when the applicant only asks to edit part of it.',
            'I left every entry in place. Which specific line or role would you like me to change?',
          )
        removedLabels.push([item.title, item.subtitle].filter(Boolean).join(' · '))
        removable = undefined
        list.splice(index, 1)
      } else {
        if (edit.value >= list.length) requireRevision('The target position must be in range.')
        list.splice(index, 1)
        list.splice(edit.value, 0, item)
      }
    }
  }
  const validated = schema.parse(next)
  let missingYear = ''
  const checkNew = (value = '', prior = '') => {
    if (value === prior) return
    if (excluded(value)) requireRevision('Remove the detail the applicant asked to leave out.')
    checkDuties(value, experienceSource)
  }
  for (const key of contentFields.options) checkNew(validated[key], r[key])
  for (const [key, title] of Object.entries(validated.titles ?? {}))
    checkNew(title, r.titles?.[key as keyof NonNullable<Resume['titles']>])
  for (const key of entryKeys(validated)) {
    for (const [i, item] of validated[key]!.entries()) {
      const prior = r[key]?.[i]
      for (const field of ['title','subtitle','details','dates'] as const) checkNew(item[field], prior?.[field])
      if (prior?.dates !== item.dates && relativeDate.test(item.dates)) {
        item.dates = prior?.dates ?? ''
        missingYear = item.title
      }
    }
  }
  if (r.summary && !validated.summary) removedLabels.push('your summary')
  if (validated.lead && !validated[validated.lead]?.length && validated.lead !== r.lead)
    requireRevision('Only lead with sections containing text.')
  if (isDeepStrictEqual(r, validated)) return { text: 'Your résumé already matches the proposed edits.' }
  if (missingYear) return { text: 'What calendar year should I use for “' + missingYear + '”? I left the date unchanged for now.', reviewOnly: true, change: documentChange(validated) }
  // Counting rows misses replacements. A job addition may close an old role
  // and reorder rows, but should not silently overwrite existing content.
  if (edits.some((edit) => edit.op === 'add' && edit.path === 'experience')) {
    const remaining = [...validated.experience]
    const replacedJob = r.experience.some((old) => {
      const index = remaining.findIndex((job) => isDeepStrictEqual({ ...job, dates: old.dates }, old))
      if (index < 0) return true
      remaining.splice(index, 1)
      return false
    })
    const changed = Object.keys(validated).filter((key) => {
      const field = key as keyof Resume
      const value = r[field]
      return (
        field !== 'experience' &&
        (typeof value === 'string' || Array.isArray(value) || field === 'credentials') &&
        !isDeepStrictEqual(value, validated[field])
      )
    })
    if (replacedJob || changed.length) {
      const scope =
        !replacedJob && changed.length === 1 && changed[0] === 'summary'
          ? 'your summary'
          : 'existing résumé content'
      return {
        text: `This job update also changes ${scope}. Compare the changes before saving. Your saved résumé is unchanged.`,
        reviewOnly: true,
        change: documentChange(validated),
      }
    }
  }
  if (
    fewerBullets &&
    !/\b(?:merge|combine|deduplicate|remove|delete|drop) (?:these |the |my |two |those |first |last |second |third |repeated |duplicate )*(?:bullets?|points?|lines?)\b/i.test(
      instruction.replace(/\b(?:without|never|do not|don['’]t) .{0,30}/gi, ''),
    )
  )
    return {
      text: 'This version has fewer bullet points. Compare it with the original before saving.',
      reviewOnly: true,
      change: documentChange(validated),
    }
  return {
    text: removedLabels.length
      ? 'This would remove ' +
        removedLabels.join(' and ') +
        '. Your résumé is unchanged until you apply it.'
      : text,
    ...review,
    ...(removedLabels.length > 0 && { reviewOnly: true }),
    change: edits.length === 1 && single ? single : documentChange(validated),
  }
}

export type DraftInput = {
  mode: 'import' | 'draft'
  resume: Resume
  text: string
  links?: string[]
  composeLayout?: boolean
}

function bodyLinks(r: Resume) {
  return [
    ...entryKeys(r).flatMap((k) => r[k]!.flatMap((e) => [e.link, ...(e.extraLinks ?? [])])),
    ...(r.credentialLinks ?? []).map((ref) => ref.url),
  ].filter((url): url is string => !!url)
}

// Only expose placement for URLs already present in the approved file links.
export function importedProfiles(input: DraftInput) {
  if (input.mode !== 'import' || !input.links?.length) return []
  const links = new Set(input.links)
  return contactItems(input.resume.contact).filter((url) => links.has(url) && safeLink(url))
}

const printedUrl = /\b(?:https?:\/\/|www\.|[\w.-]+\.[a-z]{2,}\/)[^\s|<>"']+/gi

function importedContact(value: string, input: DraftInput, links: ReadonlySet<string>) {
  const original = contactItems(input.resume.contact)
  const reserved = new Set(bodyLinks(input.resume).map(linkKey))
  const items = contactItems(value)
  const visible = input.text.replace(printedUrl, ' ')
  // An annotation is evidence only for its whole URL. It cannot supply a
  // name, an email address, or part of another link.
  for (const part of items) {
    const annotated = links.has(part)
    if (!annotated && !part.match(printedUrl)) {
      checkIdentity(part, visible)
      continue
    }
    const valid = (annotated || /https?:\/\//i.test(part)) ? safeLink(part) : true
    const supplied = annotated || hasExactUrl(input.text, part)
    const belongsToEntry = reserved.has(linkKey(part)) && !original.includes(part)
    if (!valid || !supplied || belongsToEntry)
      requireRevision(
        'Use the exact personal URL from the header. Keep project and certificate links on their entries.',
      )
  }

  // The local importer knows which targets were actually on the header row.
  // Recover those even if the model kept only the visible label or omitted it.
  const profiles = importedProfiles(input)
  if (!profiles.length) return value
  const kept = items.filter((part) => !profileLabel.test(part) || original.includes(part))
  for (const url of profiles) {
    const index = kept.findIndex((part) => linkKey(part) === linkKey(url))
    if (index < 0) kept.push(url)
    else kept[index] = url
  }
  const contact = kept.join(' | ')
  return contact.length <= 500 ? contact : input.resume.contact
}

export function compileDraft(raw: string, input: DraftInput, recover = false) {
  const { text, resume, design } = draft.parse(jsonOutput(raw))
  if (!input.composeLayout && design) requireRevision('Omit design. Preserve the selected layout.')
  const seed = input.resume
  const source = [input.text, seed.role].join('\n')
  const evidence = input.mode === 'draft' ? workEvidence(input.text) : source
  const excluded = exclusions(input.text)
  const omitted = new Map<string, string[]>()
  const trimQuote = (text: string, max = 44) => {
    const value = text.trim().replace(/\s+/g, ' ')
    if (value.length <= max) return value
    const cut = value.lastIndexOf(' ', max - 1)
    return value.slice(0, cut >= max / 2 ? cut : max - 1).trimEnd() + '…'
  }
  const noteOmitted = (label: string, sample?: string) => {
    const list = omitted.get(label) ?? []
    const clean = sample && !excluded(sample) ? trimQuote(sample) : undefined
    if (clean && !list.includes(clean) && list.length < 3) list.push(clean)
    omitted.set(label, list)
  }
  // Keep the strict interpreter for individual fields. Only the first-draft
  // workflow may salvage verified parts for the applicant's review.
  function verified(label: string, check: () => void, sample?: string) {
    try {
      check()
      return true
    } catch (error) {
      if (!recover || input.mode !== 'draft' || !(error instanceof RevisionNeeded)) throw error
      const detail = error.message.match(/Unsupported:\s*([^.]+)\./i)?.[1]
      noteOmitted(label, detail ?? sample)
      return false
    }
  }
  if (input.mode === 'draft') {
    for (const [key, title] of Object.entries(resume.titles ?? {})) {
      if (excluded(title) || !verified('heading', () => { checkTools(title.replace(/\b(?:LANGUAGES|SKILLS|WORK|EXPERIENCE|EDUCATION|PROJECTS|VOLUNTEERING|CERTIFICATES|INTERESTS|COURSEWORK|CERTIFICATIONS)\b/g, ''), evidence); checkDuties(title, evidence) }))
        delete resume.titles![key as keyof NonNullable<Resume['titles']>]
    }
    if (resume.summary) resume.summary = resume.summary.split(/(?<=[.!?])\s+/).filter(sentence =>
      verified('summary', () => {
        if (excluded(sentence)) requireRevision('Respect exclusions.')
        checkDuties(sentence, evidence)
        checkTools(sentence, evidence)
        checkEvidence(sentence, source)
      })).join(' ')
  }
  const sourceLinks = new Set(input.links)
  const linkSource = [source, ...bareGithubUrls(input.text), ...sourceLinks].join('\n')
  if (!Object.values(resume).some((v) => (typeof v === 'string' || Array.isArray(v)) && v.length))
    requireRevision(
      'No fields extracted. Use the source text and leave only genuinely unknown fields empty.',
    )
  for (const key of contentFields.options) {
    if (input.mode === 'draft' && (key === 'role' || key === 'name') && seed[key]) continue
    const value = resume[key]
    if (!value) continue
    if (input.mode === 'draft' && key === 'skills') {
      resume.skills = value.split('\n').flatMap(line => {
        const match = line.match(/^([^:]{1,40}):\s+/)
        const label = match?.[1]
        const parts = line.slice(match?.[0].length ?? 0).split(/[,;·]/).map(s => s.trim()).filter(Boolean)
        const kept = parts.filter(skill => verified('skills', () => {
          if (excluded(skill)) requireRevision('Respect exclusions.')
          checkEvidence(skill, evidence)
          checkSkills(skill, evidence, true)
        }, skill))
        if (!kept.length) return []
        const prefix =
          label && !excluded(label) &&
          !label.toLowerCase().split(/\s+/).every(w => kept.join(' ').toLowerCase().split(/\W+/).some(t => stemWord(t) === stemWord(w))) &&
          (skillLabels.test(label) ||
            (() => {
              try {
                checkTerms(label, evidence, true)
                return true
              } catch {
                return false
              }
            })())
        return [(prefix ? label + ': ' : '') + kept.join(', ')]
      }).join('\n')
      continue
    }
    if (input.mode === 'draft' && !verified(key, () => {
      if (excluded(value)) requireRevision('Respect exclusions.')
      if (key === 'role') checkTerms(value, source)
      if (key === 'summary' || key === 'credentials') {
        checkProse(value)
        checkTools(value, evidence)
        if (key === 'credentials') checkTerms(value, evidence)
      }
      if (key !== 'contact' && key !== 'name') checkEvidence(value, source, '', key)
      else checkIdentity(value, source)
    }, value)) {
      delete resume[key]
      if (key === 'credentials') delete resume.credentialLinks
      continue
    }
    if (key === 'contact' && input.mode === 'import')
      resume.contact = importedContact(value, input, sourceLinks)
    else if (key === 'name' || key === 'contact')
      checkIdentity(value, input.mode === 'import' ? input.text.replace(printedUrl, ' ') : source)
    else {
      checkEvidence(value, source, '', key)
      if (key === 'role' || key === 'skills') checkTerms(value, source)
    }
  }
  for (const key of lists) {
    if (input.mode === 'draft' && resume[key]) {
      resume[key] = resume[key].filter(item => verified(key, () => {
        if (excluded([item.title,item.subtitle,item.dates].join(' '))) requireRevision('Respect exclusions.')
        checkDuties(item.title + ' ' + item.subtitle, evidence)
        if (relativeDate.test(item.dates)) {
          item.dates = ''
          noteOmitted('dates')
        }
        if (key === 'experience') checkEmployment(item, evidence, false, true)
        else checkTerms(item.title + ' ' + item.subtitle, evidence, true)
        checkEvidence([item.title, item.subtitle, item.dates].join('\n'), evidence)
        item.details = item.details.split('\n').filter(line => verified('work details', () => {
          if (excluded(line)) requireRevision('Respect exclusions.')
          checkProse(line)
          checkDuties(line, evidence)
          checkTools(line, evidence)
          checkEvidence(line, evidence, '', key + ' entry')
        }, line)).join('\n')
      }, item.title))
    }
    for (const item of resume[key] ?? []) {
      if (input.mode === 'draft') checkProse(item.details)
      checkEvidence(
        [item.title, item.subtitle, item.dates, item.details].join('\n'),
        source,
        '',
        `${key} entry`,
      )
      checkTerms(item.title + ' ' + item.subtitle, source, input.mode === 'draft')
      checkLink(item.link, linkSource)
      for (const url of item.extraLinks ?? []) checkLink(url, linkSource)
    }
  }
  if (omitted.size && !resume.summary && !resume.skills && !resume.credentials && !lists.some(k => resume[k]?.length))
    requireRevision('Use the actual job title, organization and tasks from the notes.')
  for (const reference of resume.credentialLinks ?? []) {
    checkLink(reference.url, linkSource)
    if (!certificateLines(resume.credentials).includes(reference.text))
      requireRevision('Link a certificate only to an exact line in credentials.')
  }
  const next = schema.parse({
    ...seed,
    ...resume,
    name: input.mode === 'draft' && seed.name ? seed.name : input.mode === 'draft' ? titleCaseIfLower(resume.name || seed.name) : resume.name || seed.name,
    role: input.mode === 'draft' && seed.role ? seed.role : input.mode === 'draft' ? titleCaseIfLower(resume.role || seed.role) : resume.role || seed.role,
    ...(input.mode === 'draft' && resume.experience && {
      experience: resume.experience.map(item => ({ ...item, title: titleCaseIfLower(item.title) })),
    }),
    contact: resume.contact || seed.contact,
  })
  // Model extraction must not silently replace populated local content with
  // empty fields. Keep the original fields for the user to compare in review.
  const restored: string[] = []
  if (input.mode === 'import') {
    for (const k of ['skills', 'credentials', 'summary'] as const) {
      if (seed[k]?.trim() && !next[k]?.trim()) {
        next[k] = seed[k]!
        restored.push(k)
      }
    }
    const identities = new Set(
      entryKeys(next).flatMap((k) => next[k]!.map((e) => e.title.trim().toLowerCase())),
    )
    for (const k of entryKeys(seed)) {
      if (
        !seed[k]!.length ||
        next[k]?.length ||
        seed[k]!.every((e) => identities.has(e.title.trim().toLowerCase()))
      )
        continue
      next[k] = structuredClone(seed[k]!)
      restored.push(k)
    }
    if (
      seed.credentialLinks?.length &&
      seed.credentials &&
      !seed.credentialLinks.every((l) => next.credentials?.includes(l.text))
    ) {
      next.credentials = seed.credentials
      if (!restored.includes('credentials')) restored.push('credentials')
    }
    if (seed.credentialLinks?.length || resume.credentialLinks?.length) {
      const retained = seed.credentialLinks ?? []
      const placed = new Set([...contactItems(next.contact), ...bodyLinks(seed)].map(linkKey))
      const additional = (resume.credentialLinks ?? []).filter(
        (l) =>
          certificateLines(next.credentials).includes(l.text) &&
          !placed.has(linkKey(l.url)) &&
          !retained.some((existing) => existing.text === l.text),
      )
      next.credentialLinks = [...retained, ...additional].slice(0, 20)
    }
  }
  // Reassemble import annotations by identity, never by model output order.
  // Keep the original primary URL first, even if the PDF annotation list was
  // returned in a different order. Leave ambiguous associations for review.
  const originals = entryKeys(seed).flatMap((k) => seed[k]!)
  const entries = entryKeys(next).flatMap((k) => next[k]!)
  const normalize = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
  const assignments = new Map<(typeof entries)[number], string[]>()
  const attached = new Set<string>()
  if (input.mode === 'import') {
    for (const url of contactItems(next.contact)) if (sourceLinks.has(url)) attached.add(linkKey(url))
    for (const ref of next.credentialLinks ?? []) if (sourceLinks.has(ref.url)) attached.add(linkKey(ref.url))
    for (const original of originals) {
      const targets = [original.link, ...(original.extraLinks ?? [])].filter(
        (url): url is string => !!url && sourceLinks.has(url),
      )
      if (!original.title.trim() || !targets.length) continue
      const sameTitle = (e: typeof original) => normalize(e.title) === normalize(original.title)
      const sameEntry = (e: typeof original) =>
        sameTitle(e) &&
        normalize(e.subtitle) === normalize(original.subtitle) &&
        normalize(e.dates) === normalize(original.dates)
      const unique = originals.filter(sameTitle).length === 1 && entries.filter(sameTitle).length === 1
      const match = unique ? sameTitle : sameEntry
      const candidates = entries.filter(match)
      if (candidates.length !== 1 || (!unique && originals.filter(sameEntry).length !== 1)) continue
      assignments.set(candidates[0], targets)
      for (const url of targets) attached.add(linkKey(url))
    }
  }
  for (const item of entries) {
    const supplied = assignments.get(item) ?? []
    const standalone = item.details
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^(?:www\.)?github\.com\/\S+$/i.test(line))
    const returned = [item.link, ...(item.extraLinks ?? [])]
    const additions = [...standalone.flatMap(bareGithubUrls), ...returned].filter(
      (url): url is string => !!url && !attached.has(linkKey(url)),
    )
    const urls = [...new Set([...supplied, ...additions])]
    if (returned.some((url) => url && attached.has(linkKey(url)))) {
      delete item.link
      delete item.extraLinks
    }
    if (!urls.length) continue
    for (const url of urls) checkLink(url, linkSource)
    item.link = urls[0]
    if (urls.length > 1) item.extraLinks = urls.slice(1, 6)
    item.details = item.details
      .split('\n')
      .filter(
        (line) =>
          !urls
            .slice(0, 6)
            .some((url) => line.trim() === url || line.trim() === url.replace(/^https?:\/\//i, '')),
      )
      .join('\n')
  }
  const notes = [omitted.has('dates') ? 'What calendar year should I put on the entry without a date?' : excluded(text) && input.mode === 'draft' ? 'What’s one task you’d like to highlight?' : text]
  if (omitted.size) {
    const details = [...omitted.entries()].map(([k, items]) => {
      const name = k === 'role' ? 'headline' : k.startsWith('custom') ? 'extra section' : k
      return items.length ? `${name} (“${items.join('”, “')}”)` : name
    })
    notes.unshift('I skipped wording not in your notes: ' + details.join('; ') + '.')
  }
  if (restored.length)
    notes.push(
      'Kept local content for ' + restored.join(', ') + '. Check these sections against the original.',
    )
  if (input.mode === 'import') {
    const retained = new Set(numbers(JSON.stringify(next)))
    if (numbers(input.text).some((n) => !retained.has(n)))
      notes.push('Some figures or dates differ from the source. Compare them before saving.')
    const placed = new Set([...contactItems(next.contact), ...bodyLinks(next)])
    if (input.links?.some((link) => !placed.has(link)))
      notes.push('Check the extracted links. Some could not be assigned to entries.')
    if (sections.some((key) => next[key].length < seed[key].length))
      notes.push('The model grouped fewer entries than the local importer. Check each section.')
    const bulletCount = (r: Resume) =>
      entryKeys(r)
        .flatMap((k) => r[k]!)
        .reduce((sum, item) => sum + item.details.split('\n').filter((s) => s.trim()).length, 0)
    if (bulletCount(next) < bulletCount(seed))
      notes.push(
        'This version has fewer bullet points than the local import. Compare the original text or restore the local fields.',
      )
  }
  return {
    resume: schema.parse(groupIssuers(design ? composeDesign(next, design) : next)),
    text: notes.join(' '),
    ...(input.mode === 'import' && { opening: text, checks: notes.slice(1) }),
  }
}
