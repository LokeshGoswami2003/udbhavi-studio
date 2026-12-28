import { importGaps } from '../shared/importReview.ts'
import { adviceOnly, skillClaims } from './conversation.ts'
import { isDeepStrictEqual } from 'node:util'
import { entryKeys, readField, type Layout, type Message, type Resume } from '../shared/resume.ts'
import { bareGithubUrls, contactItems } from '../shared/contact.ts'
import { skillGroups } from './typography.ts'
import { dutyOpening, genericOpening } from '../shared/coaching.ts'
import { RevisionNeeded, ScopeConflict, type DraftInput } from './agent.ts'

const lines = (s: string) =>
  s
    .split('\n')
    .map((v) => v.trim())
    .filter(Boolean)
const words = (s: string) => s.match(/[\p{L}\p{N}][\p{L}\p{N}+#.'’-]*/gu) ?? []

export function contentStats(r: Resume) {
  const entries = entryKeys(r).flatMap((k) => r[k]!)
  const bullets = entries.flatMap((e) => lines(e.details))
  const text = [
    r.role,
    r.summary,
    r.skills,
    r.credentials,
    ...entries.flatMap((e) => [e.title, e.subtitle, e.dates, e.details]),
  ].join('\n')
  return { text, wordCount: words(text).length, bulletCount: bullets.length, entries }
}

export function sameContent(a: Resume, b: Resume) {
  return (
    [
      'name',
      'role',
      'contact',
      'summary',
      'skills',
      'credentials',
      'credentialLinks',
      'earlyCareer',
      'titles',
      ...entryKeys(a),
      ...entryKeys(b),
    ] as const
  ).every((k) => isDeepStrictEqual(a[k], b[k]))
}

// Keep punctuation in technology names. C, C++, C#, .NET and Node.js
// must match their own evidence. Do not collapse them into related words.
const jobTerms = (s: string) => s.match(/\.?[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*(?:[+#]+)?/gu) ?? []
const terms = (s: string) => jobTerms(s.toLowerCase())
const ordinary = new Set(
  'a an and at as by for from in into of on or the to with who is was has have that this their'.split(
    ' ',
  ),
)

// The preview shortcut has no conversation evidence.
export function verifyJobSummary(r: Resume, value: string, posting: string) {
  const known = new Set(terms(contentStats(r).text))
  const job = new Set(terms(posting))
  if (
    !value.trim() ||
    terms(value).some((term) => job.has(term) && !known.has(term) && !ordinary.has(term))
  )
    throw new ScopeConflict(
      'Use only the résumé’s own terms for skills and experience. Omit words found only in the posting. Ask a question with empty edits if evidence is missing.',
      'I left your summary unchanged because I couldn’t match the wording to your saved experience. Which project or role best shows your fit?',
    )
}

// For ordinary editing, check the whole result, including achievement
// bullets. A skill supplied in a real follow-up can be used immediately.
const connectingWords = new Set(
  'across after along also an are around both but can could deliver delivered during each focused help helped helping improve improved including it its more new our over part through use used using we will within work worked working years your'.split(
    ' ',
  ),
)
export function verifyPostingClaims(
  before: Resume,
  after: Resume,
  posting: string,
  evidence: string,
  history: Message[] = [],
  source: 'posting' | 'preferences' = 'posting',
) {
  if (sameContent(before, after)) return
  const known = new Set(terms(contentStats(before).text + '\n' + skillClaims(evidence)))
  const job = new Set(terms(posting))
  const unconfirmed = jobTerms(contentStats(after).text).filter((word) => {
    const key = word.toLowerCase()
    return job.has(key) && !known.has(key) && !ordinary.has(key) && !connectingWords.has(key)
  })
  if (unconfirmed.length) {
    const discussed = new Set(
      terms([evidence, ...history.filter((m) => m.from === 'you').map((m) => m.text)].join('\n')),
    )
    const mentioned = unconfirmed.some((word) => discussed.has(word.toLowerCase()))
    const specific = unconfirmed.find((word) => /[A-Z0-9.+#]/.test(word))
    const unsupported = specific ?? unconfirmed[0]
    if (source === 'preferences')
      throw new ScopeConflict(
        '“' + unsupported.slice(0, 60) + '” comes only from coachingNote. Use only the résumé and applicant evidence for claims.',
        'I left out a detail from your preferences that I couldn’t confirm in your experience.',
      )
    throw new ScopeConflict(
      'The proposed wording claims a term from the job posting without applicant evidence. Leave out “' +
        unsupported.slice(0, 60) +
        '”. Do not ask about a skill the applicant already ruled out.',
      mentioned || !specific
        ? 'I left that requirement out. Which project or role would you like to emphasize instead?'
        : 'I saw “' +
            unsupported.slice(0, 60) +
            '” in the posting. Have you used it in a project or at work?',
    )
  }
}

export const tuneSpacing =
  /\b(?:improve|adjust|fix|polish|optimi[sz]e|refine|tweak) (?:my |the |this )?(?:layout|spacing|formatting)\b/i

// A short confirmation can refer to one concrete question on the current
// version. Never turn earlier chat or selected PDF text into a new instruction.
const confirmation =
  /^(?:yes|yep|yeah|yup|sure|please do|go ahead|do it|ok(?:ay)?|sounds good|looks good(?: to me)?)(?:,? (?:please|go ahead|do it))?[.! ]*$/i

export function followUp(request: string, last: Message | undefined, version?: number) {
  const answer = request.trim()
  if (
    /^(?:no(?:pe)?(?:,? thanks)?|not really|not now|skip(?: it| this)?|leave it(?: as is)?|never mind|nevermind)[.! ]*$/i.test(
      answer,
    )
  )
    return { advice: 'Respect the decline. Do not make any edits or repeat the suggestion.' }
  if (!confirmation.test(answer)) return
  if (
    last?.from === 'studio' &&
    last.change &&
    !last.status &&
    (version === undefined || last.base === version)
  )
    return { pending: true as const, advice: 'The suggestion is still waiting for approval.' }
  if (
    last?.from !== 'studio' ||
    last.provider !== 'kimi' ||
    (last.change ? last.status !== 'applied' : !!last.status) ||
    (version !== undefined &&
      (last.base === undefined || (last.reappliedAt ?? last.base + Number(!!last.change)) !== version))
  )
    return {
      advice:
        'There is no current proposal to confirm. Ask what the applicant wants changed without editing.',
    }
  const question = last.text
    .trim()
    .split(/(?<=[.!])\s+|\n+/)
    .at(-1)
  if (
    !question?.endsWith('?') ||
    /\b(?:either|or)\b|(?:\band\b|&)\s+(?:(?:also|your|my|the|first|last|latest)\s+)*(?:rewrite|shorten|change|edit|update|add|move|adjust|skills|summary|profile|bullet|experience|projects|education|spacing|margins?)\b/i.test(
      question,
    ) ||
    (last.text.match(/\?/g)?.length ?? 0) > 1
  )
    return {
      advice:
        'A brief yes does not identify a single choice. Ask one clarifying question without editing.',
    }
  if (
    !/^(?:should (?:I|we)|would you like (?:me )?to|shall (?:I|we)|want(?: me to)?|can I) [^?]{1,260}\?$/i.test(
      question,
    )
  )
    return {
      advice:
        'The applicant answered a question, not an offer to edit. Ask for one concrete example before editing.',
    }
  if (/\b(?:delete|remove|drop|omit|clear|cut(?: out)?|erase|discard)\b/i.test(question))
    return {
      advice: 'Ask the applicant to name the item to remove. Do not delete anything on a bare yes.',
    }
  if (
    /\b(?:summary|profile)\b/i.test(question) &&
    !/\b(?:reorder|move|layout|spacing|margins?)\b/i.test(question)
  )
    return { field: 'summary' as const }
  if (
    /\b(?:skills (?:section|list)|to (?:the |your )?(?:technical )?skills|your skills)\b/i.test(question)
  ) {
    if (
      /\b(?:don['’]t see|do not see|not (?:listed|mentioned)|missing|haven['’]t mentioned)\b/i.test(
        last.text,
      )
    )
      return {
        advice: 'Ask how the applicant has used the missing skill. Do not add it yet.',
        clarify:
          'Where have you used that skill? One example from work, a project or a class is enough.',
      }
    return { field: 'skills' as const }
  }
  if (/\b(?:replace|rewrite|shorten|add (?:a|another) (?:job|role|project))\b/i.test(question))
    return { preview: true as const }
  if (/\b(?:margins?|spacing|section gaps?|line height|font size|page breaks?)\b/i.test(question))
    return { layout: question }
  return { preview: true as const }
}

export function confirmedLayout(request: string, last: Message | undefined, version?: number) {
  return followUp(request, last, version)?.layout
}

// Read locks only from the applicant's instruction. A posting, selected PDF
// text or an earlier request must never grant or revoke editing authority.
function verifyProtectedFields(before: Resume, after: Resume, instruction: string) {
  const locks = instruction.matchAll(
    /\b(?:don['’]t|do not|never|without)\s+(?:edit|editing|change|changing|alter|altering|touch|touching|rewrite|rewriting|update|updating|modify|modifying)\s+([^.!?;\n]+)|\b(?:no changes (?:at all )?to|preserve|retain)\s+([^.!?;\n]+)|\b(?:keep|leave)\s+([^.!?;\n]+?)\s+(?:unchanged|intact|alone|as[ -]is|the same)\b|\bkeep\s+((?:(?:all|the|my|existing|original|same|current|work|employment|job|company)\s+)*(?:dates|employers|titles|company names)\b[^.!?;\n]*)/gi,
  )
  for (const match of locks) {
    const clause = (match[1] ?? match[2] ?? match[3] ?? match[4]).split(
      /\b(?:but|except|instead|and (?:then |please )?(?:edit|change|rewrite|update|add|revise|shorten|tighten))\b/i,
      1,
    )[0]
    const sections = clause.replace(
      /\b(?:employment|work|experience|education|job|project|company|employer) (?:dates?|titles?|names?)\b/gi,
      '',
    )
    const fields = [
      ['summary', /\b(?:summary|profile|objective)\b/i],
      ['role', /\b(?:title|headline|role)\b/i],
      ['skills', /\bskills\b/i],
      ['experience', /\b(?:experience|employment|work history)\b/i],
      ['education', /\beducation\b/i],
      ['projects', /\bprojects\b/i],
      ['credentials', /\b(?:certifications|credentials)\b/i],
      ['contact', /\bcontact\b/i],
      ['name', /\bname\b/i],
    ] as const
    for (const [key, pattern] of fields) {
      if (pattern.test(sections) && !isDeepStrictEqual(before[key], after[key]))
        throw new ScopeConflict(
          'The applicant asked you to keep ' + key + ' unchanged.',
          'I left your ' + key + ' unchanged. Which part would you like me to work on instead?',
        )
    }
    // Enforce every named constraint, including dates attached to the
    // right employer. Comparing independently sorted lists loses that link.
    for (const [field, pattern, label] of [
      ['dates', /\bdates?\b/i, 'dates'],
      ['subtitle', /\b(?:employers?|compan(?:y|ies)|organizations?)\b/i, 'employers'],
      ['title', /\b(?:job title|titles)\b/i, 'job titles'],
    ] as const) {
      if (!pattern.test(clause)) continue
      for (const key of field === 'dates' ? entryKeys(before) : (['experience'] as const)) {
        const next = after[key] ?? []
        for (const [index, row] of before[key]!.entries()) {
          const identifiers = (['title', 'subtitle', 'dates'] as const).filter(
            (k) => k !== field && row[k],
          )
          const matches = identifiers.length
            ? next.filter((item) => identifiers.every((k) => item[k] === row[k]))
            : []
          const corresponding = matches.length === 1 ? matches[0] : next[index]
          if (!corresponding || corresponding[field] !== row[field])
            throw new ScopeConflict(
              'Preserve all original ' + label + ' on the correct entries.',
              'Your ' + label + ' are unchanged. Which line should I reword?',
            )
        }
      }
    }
  }
}

// The model can revise the text. A request to tailor that text does not grant
// permission to redesign the file. Exact local commands are already explicit.
export function verifyDesign(before: Resume, after: Resume, request: string) {
  const instruction = request.split('\nSelected PDF text:')[0]
  if (adviceOnly(instruction))
    throw new RevisionNeeded('Give feedback only. Return an empty edits array and no pagePlan.')
  verifyProtectedFields(before, after, instruction)
  if (
    /\b(?:(?:keep|preserve|retain|don['’]t (?:change|rewrite)|do not (?:change|rewrite)|without (?:changing|rewriting)) (?:(?:my|the|all|current|existing|original|every|any) )*(?:wording|text|content|words?)|(?:layout|formatting|spacing) only)\b/i.test(
      instruction,
    ) &&
    !sameContent(before, after)
  )
    throw new RevisionNeeded(
      'Keep the wording, contact details, headings and every entry intact. Only change the requested layout settings.',
    )
  const switching = after.template !== before.template || (!!before.structure && !after.structure)
  const locked =
    /\b(?:preserve|keep|retain|don['’]t change|do not (?:change|alter|touch)|without (?:changing|altering))\s+(?:(?:the|my|this|all|existing|original|current|same|selected|any)\s+)*(?:formatting|styling|layout|design)\b/i.test(
      instruction,
    )
  if (
    before.pageBreaks?.join() !== after.pageBreaks?.join() &&
    (locked ||
      /\b(?:keep|preserve|retain|don['’]t change|do not change) (?:my |the |these |current )*page breaks?\b/i.test(
        instruction,
      ))
  )
    throw new RevisionNeeded('Keep the current page breaks.')
  if (switching) {
    const named = new RegExp(
      '\\b(?:switch(?: over)? to|change to|choose|pick|select|use|try|apply|move to|convert to) (?:the )?' +
        after.template +
        '(?: (?:template|layout|design|style)\\b|(?=[.,!?]|$| and ))|\\b(?:template|layout|design) (?:to )?' +
        after.template +
        '\\b',
      'i',
    )
    const automatic =
      /\b(?:choose|pick|select|switch to|use|try|apply|recommend|find) (?:the |a )?(?:best|another|different|suitable|new|better|best[- ]fitting)\s+template\b/i
    const preserve =
      /\b(?:keep|retain|preserve|don['’]t change|do not change)\s+(?:my |this |the )?(?:current |selected |same )?(?:template|design|layout)\b/i
    if (
      locked ||
      preserve.test(instruction) ||
      (!named.test(instruction) &&
        !automatic.test(instruction) &&
        instruction.trim().toLowerCase() !== after.template.toLowerCase())
    )
      throw new RevisionNeeded(
        'Keep the selected ' + before.template + ' template. Only make the requested edits.',
      )
  }
  const redesign =
    /\b(?:redesign|reformat|restyle|change (?:the )?(?:look|layout)|improve (?:the )?(?:formatting|layout))\b/i.test(
      instruction,
    )
  const fit =
    /\b(?:compact|condense|density|(?:one|single|1)[ -]?page|fill (?:the )?page|fit (?:it |this |everything )?(?:on|onto|into) (?:a |the )?page)\b/i
  const allowed = {
    paperSize: /\b(?:paper|page size|letter|a4)\b/i,
    typeface: /\b(?:font|typeface|typography|sans|serif|humanist)\b/i,
    headings: /\b(?:heading[s]?|section titles?|underline|rules?)\b/i,
    alignment: /\b(?:align(?:ment)?|center|centre|left.align|header)\b/i,
    margins: /\bmargins?\b/i,
    bodySize: /\b(?:font|type|text|body) size|[0-9]\s*(?:pt|points?)\b|larger text|smaller text/i,
    compact: /\b(?:spacing|tighter|roomier|looser)\b/i,
    accent:
      /\b(?:accent|colou?rs?|theme|monochrome|black|white|teal|blue|green|purple|orange|navy|ink|pine|plum|clay|cobalt)\b/i,
    icons: /\bicons?\b/i,
    linkStyle:
      /\b(?:link (?:style|labels?)|(?:short|full|shorten|show|hide) (?:the |my )?(?:links?|urls?))\b/i,
    linkColor: /\b(?:(?:hyper)?links?|urls?|monochrome|black and white)\b/i,
    lineSpacing: /\b(?:spacing|leading|line height|space between lines)\b/i,
    sectionGap: /\b(?:spacing|section gaps?|space (?:between|above) sections)\b/i,
    emphasis: /\b(?:bold|emphasis|emphasi[sz]e|highlight|underline)\b/i,
  }
  for (const field of Object.keys(allowed) as (keyof typeof allowed)[]) {
    if (
      readField(before, { field, value: '' }) === readField(after, { field, value: '' }) ||
      (switching && after[field] === undefined)
    )
      continue
    if (locked)
      throw new RevisionNeeded(
        'The user asked to preserve the design. Keep the current ' + field + ' setting.',
      )
    if (
      redesign ||
      (tuneSpacing.test(instruction) && (field === 'lineSpacing' || field === 'sectionGap')) ||
      allowed[field].test(instruction) ||
      (fit.test(instruction) && ['compact', 'margins', 'bodySize', 'lineSpacing', 'sectionGap'].includes(field))
    )
      continue
    throw new RevisionNeeded(
      'Keep the current ' + field + ' setting. Do not apply unrelated formatting.',
    )
  }
  if (
    !switching &&
    (locked ||
      (!redesign &&
        !/\b(?:lead with|first|top|order|reorder|prioriti[sz]e|structure|sections?|before|after|move|organize|reorganize|rearrange)\b/i.test(
          instruction.replace(
            /\b(?:first|top) (?:bullet|point|sentence|line|result|role|job|project)\b/gi,
            '',
          ),
        ))) &&
    (before.lead !== after.lead || before.order?.join() !== after.order?.join())
  )
    throw new RevisionNeeded('Preserve the current section order while editing the wording.')
}

type Candidate = { resume: Resume; layout: Layout }
// Only collect facts, ignoring list numbering, contact details and URL paths.
// "420 ms" and "420ms" denote the same measurement.
const evidence = (text: string) =>
  new Set(
    (
      text
        .replace(/(?:https?:\/\/|www\.|github\.com\/)\S+|\S+@\S+/gi, ' ')
        .replace(/\+?\d[\d ().-]{8,}\d(?!\d)/g, (match) =>
          match.replace(/\D/g, '').length >= 10 ? ' ' : match,
        )
        .replace(/(?:^|\s)\d{1,2}\)\s+|^\s*\d{1,2}\.\s+/gm, ' ')
        .match(/\b\d+(?:[,.]\d+)*(?:\s?(?:%|\+|ms\b|[kmb]\b))?/gi) ?? []
    ).map((n) => n.replace(/[,\s]/g, '').toLowerCase()),
  )

// A second attempt at a line or page limit may condense prose. It must
// still include the first attempt's additions, identity, links and figures.
export function retainsEdit(first: Resume, next: Resume) {
  const prose = (text: string) => ({ populated: !!text.trim(), figures: evidence(text) })
  const snapshot = (r: Resume) => {
    const { compact, bodySize, margins, summary, ...rest } = r
    return {
      ...rest,
      summary: prose(summary),
      ...Object.fromEntries(
        entryKeys(r).map((key) => [
          key,
          r[key]!.map((entry) => ({ ...entry, details: prose(entry.details) })),
        ]),
      ),
    }
  }
  return isDeepStrictEqual(snapshot(first), snapshot(next))
}
const count = (text: string) => words(text).length
const key = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]/gu, '')
const urlKey = (s: string) => s.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '')
function references(r: Resume) {
  return new Set(
    [
      ...contactItems(r.contact),
      ...entryKeys(r).flatMap((k) => r[k]!.flatMap((e) => [e.link, ...(e.extraLinks ?? [])])),
      ...(r.credentialLinks?.map((l) => l.url) ?? []),
    ]
      .filter((s): s is string => !!s)
      .map(urlKey),
  )
}

// Give the editor specific, reviewable writing problems. Sparse source
// material calls for a question, not a demand for a made-up number.
export function writingAdvice(r: Resume) {
  const tips: string[] = []
  const roles = [...r.experience, ...r.projects]
  const seen = new Set<string>()
  for (const item of roles) {
    const title = item.title.trim().slice(0, 55)
    if (!title) continue
    const bullets = lines(item.details)
    for (const [index, bullet] of bullets.entries()) {
      const tag = '“' + title + '”, bullet ' + (index + 1)
      if (dutyOpening.test(bullet))
        tips.push(tag + ' describes a responsibility. Try starting with a specific action you took.')
      const normalized = key(bullet)
      if (normalized.length > 24 && seen.has(normalized))
        tips.push(tag + ' repeats an earlier point. Keep it with the work it describes.')
      seen.add(normalized)
    }
  }
  if (genericOpening.test(r.summary.trim()))
    tips.push(
      'Try opening your summary with what you do best and one example from your work.',
    )
  const groups = skillGroups(r.skills)
  if (groups.length === 1 && !groups[0].label && groups[0].value.split(/[,;·|]/).length >= 9)
    tips.push('Group related skills on separate lines so they’re easier to find.')
  return tips.slice(0, 3)
}

const countWords = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ')
const peopleNouns = new Set(['staff', 'team', 'person', 'people', 'member', 'members', 'employee', 'employees', 'hire', 'hires', 'worker', 'workers'])
const verbStem = (w: string) =>
  w.replace(/(?:ing|ed|es|s)$/, '').replace(/e$/, '')

function coverage(input: DraftInput, candidate: Candidate) {
  const stats = contentStats(candidate.resume)
  const all = evidence(input.text)
  const saved = evidence(stats.text + ' ' + candidate.resume.contact)
  // For the omission check only, "trained four colleagues" retains "trained
  // 4 colleagues" and "scheduled 8 staff" retains "schedules for an
  // eight-person team" / "scheduled eight staff members" without hiding a
  // changed count, verb, or unrelated group.
  if (input.mode === 'draft') {
    const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ' ').replace(/\s+/g, ' ').trim()
    const prose = ' ' + normalize(stats.text) + ' '
    const linesOut = stats.text.split(/[\n.!?]+/).map(normalize).filter(Boolean)
    for (const [, left, n, right] of input.text.toLowerCase().matchAll(/\b([a-z]+) (\d|1[0-2]) ([a-z]+)\b/g)) {
      const word = countWords[Number(n)]
      if (!word || saved.has(n)) continue
      if (prose.includes(' ' + left + ' ' + word + ' ' + right + ' ')) {
        saved.add(n)
        continue
      }
      const leftRoot = verbStem(left)
      const rightIsPeople = peopleNouns.has(right)
      if (
        leftRoot.length >= 4 &&
        rightIsPeople &&
        linesOut.some((line) => {
          const tokens = line.split(' ')
          const hasLeft = tokens.some((t) => verbStem(t) === leftRoot)
          const idx = tokens.indexOf(word)
          if (!hasLeft || idx < 0) return false
          const next = tokens[idx + 1]
          return !!next && peopleNouns.has(next)
        })
      )
        saved.add(n)
    }
  }
  const missing = [...all].filter((token) => !saved.has(token))
  const links = references(candidate.resume)
  const sourceLinks = [
    ...new Set(
      [
        ...(input.links ?? []),
        ...bareGithubUrls(input.text),
        ...Array.from(input.text.matchAll(/https?:\/\/[^\s|<>"']+/gi), (m) =>
          m[0].replace(/[.,;)\]»]+$/, ''),
        ),
      ].map(urlKey),
    ),
  ]
  const missingLinks = sourceLinks.filter((link) => !links.has(link))
  const sourceWords = count(input.text)
  const thin =
    candidate.layout.pages === 1 &&
    sourceWords >= 85 &&
    (candidate.layout.fill[0] < 74 || stats.wordCount < Math.min(230, sourceWords * 0.57))
  const feedback = writingAdvice(candidate.resume)
  if ((candidate.layout.summaryLines ?? 0) > 3)
    feedback.push(
      'The summary spans ' +
        candidate.layout.summaryLines +
        ' lines. Aim for two or three by removing repetition.',
    )
  if (stats.entries.some((e) => lines(e.details).some((b) => b.length > 180)))
    feedback.push(
      'A bullet exceeds 180 characters. Tighten the wording without losing separate contributions.',
    )
  return { missing, missingLinks, links, thin, stats, feedback }
}

export function draftFeedback(input: DraftInput, candidate: Candidate) {
  const { missing, missingLinks, thin, feedback } = coverage(input, candidate)
  if (!thin && !missing.length && !missingLinks.length && !feedback.length) return
  return [
    'The ' +
      (candidate.resume.structure ? 'custom' : candidate.resume.template) +
      ' draft used ' +
      candidate.layout.fill[0] +
      '% of its first page.',
    missing.length
      ? 'Check the original source for omitted candidate figures (' +
        missing.slice(0, 12).join(', ') +
        '). Do not import numbers from a job description, contact details or instructions as accomplishments.'
      : '',
    missingLinks.length
      ? 'Some supplied links are missing. Attach the exact candidate URLs to the matching contact, project or certificate. Do not include job posting links.'
      : '',
    ...feedback,
    'Return a complete revised draft using the original evidence. Recover overlooked projects, actions, methods, scale and outcomes. Keep distinct achievements separate. Never invent details or repeat material to fill the page. If all the evidence is already used, ask about a specific missing outcome in text.',
  ]
    .filter(Boolean)
    .join(' ')
}

// A valid response can still omit details, especially if the optional repair
// timed out. Report the gaps without exposing URLs or treating them as facts.
export function draftReview(input: DraftInput, candidate: Candidate) {
  const { missing, missingLinks } = coverage(input, candidate)
  const reminders = []
  if (missing.length) {
    const figures = missing.slice(0, 5).join(', ') + (missing.length > 5 ? '…' : '')
    reminders.push('Compare these figures with your notes before saving (' + figures + ').')
  }
  if (missingLinks.length)
    reminders.push(
      missingLinks.length === 1
        ? 'One link from your notes is missing. Check the contact and project fields.'
        : missingLinks.length + ' links from your notes are missing. Review the link fields.',
    )
  return reminders.join(' ')
}

// A short or overlong first proposal is still safer than a rewrite that
// achieves a better page count by dropping a project or its supporting facts.
export function preferDraft(input: DraftInput, next: Candidate, previous: Candidate) {
  const a = coverage(input, next),
    b = coverage(input, previous)
  if (a.missing.some((n) => !b.missing.includes(n))) return false
  if ([...b.links].some((link) => !a.links.has(link))) return false
  if (previous.resume.name && key(next.resume.name) !== key(previous.resume.name)) return false
  if (previous.resume.credentials?.trim() && !next.resume.credentials?.trim()) return false
  if (
    previous.resume.credentialLinks?.some(
      (ref) =>
        !next.resume.credentialLinks?.some((link) => link.text === ref.text && link.url === ref.url),
    )
  )
    return false
  if (previous.resume.skills.trim() && !next.resume.skills.trim()) return false
  if (b.stats.entries.length > a.stats.entries.length) return false
  for (const k of entryKeys(previous.resume)) {
    if ((next.resume[k]?.length ?? 0) < previous.resume[k]!.length) return false
    const available = [...(next.resume[k] ?? [])]
    for (const e of previous.resume[k]!) {
      // A replacement job with the same number of bullets is still a loss.
      // Preserve facts and links on their own entry after any reordering.
      const used = evidence(e.dates + '\n' + e.details)
      const refs = [e.link, ...(e.extraLinks ?? [])].filter(Boolean)
      const index = available.findIndex((item) => {
        if (key(item.title) !== key(e.title)) return false
        if (e.subtitle && !item.subtitle) return false
        // A title can recur at two employers. Allow punctuation and location
        // changes, but do not transfer the achievements to a different employer.
        if ((k === 'experience' || k === 'education') && e.subtitle) {
          const organization = key(e.subtitle.split(/\s+[·|–—]\s+|,\s+/)[0])
          if (organization && !key(item.subtitle).includes(organization)) return false
        }
        if (e.details.trim() && !item.details.trim()) return false
        const facts = evidence(item.dates + '\n' + item.details)
        return (
          [...used].every((n) => facts.has(n)) &&
          refs.every((link) => [item.link, ...(item.extraLinks ?? [])].includes(link))
        )
      })
      if (index === -1) return false
      available.splice(index, 1)
    }
  }
  if (input.mode === 'import') {
    const earlier = importGaps(input.resume, previous.resume)
    const later = importGaps(input.resume, next.resume)
    return later.length < earlier.length &&
      later.every(gap => earlier.some(old => old.original === gap.original && old.field === gap.field)) &&
      !importGaps(previous.resume, next.resume).length &&
      next.resume.contact === previous.resume.contact
  }
  if (next.layout.pages !== previous.layout.pages) return next.layout.pages < previous.layout.pages
  if (a.missingLinks.length !== b.missingLinks.length)
    return a.missingLinks.length < b.missingLinks.length
  if (a.missing.length !== b.missing.length) return a.missing.length < b.missing.length
  if (next.layout.pages > 1)
    return (next.layout.overflowLines ?? Infinity) < (previous.layout.overflowLines ?? Infinity)
  if (a.feedback.length < b.feedback.length && !a.thin && a.stats.bulletCount >= b.stats.bulletCount)
    return true
  return (
    b.thin &&
    a.stats.bulletCount >= b.stats.bulletCount &&
    a.stats.wordCount > b.stats.wordCount &&
    next.layout.fill[0] > previous.layout.fill[0]
  )
}
