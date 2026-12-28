import type { PdfDesign } from '../shared/pdfDesign.ts'
import { contactItems, normalizeGithubUrl, linkCaption, linkKey, profileLabel, safeLink } from '../shared/contact.ts'
import {
  blank,
  groupIssuers,
  sectionName,
  type SectionKey,
  customKeys,
  emptyEntry,
  type Entry,
  type Resume,
  sections,
} from '../shared/resume.ts'

// Keep links attached to the row where they were found. Tabs are column breaks
// (a job and employer on the left, dates on the right), not literal content.
export type ImportLine = {
  text: string
  links?: string[]
  sectionTitle?: boolean
  sectionKey?: SectionKey
  subtitle?: boolean
}
export const bullet = /^(?:[•●◦▪■◆►‣∙·‧✓*]\s*|[-–—]\s+)/
const projectHeadings = [
  'Selected Work',
  'Selected Projects',
  'Case Studies',
  'Selected Case Studies',
  'Selected Portfolio',
  'Client Work',
  'Operations initiatives',
  'Selected engagement',
  'Strategic initiatives',
  'Process improvements',
  'Quality improvement',
  'Research publications',
]
// Combined work-history headings occur in senior CVs, including on
// continuation pages. A standalone leadership section remains independent.
const careerHeading =
  /^(?:(?:professional|relevant) )?(?:(?:career|work|employment|industry)(?: and leadership)? (?:experience|history)|(?:work|employment|professional) experience and leadership)$/
const headings = {
  summary:
    /^(?:(?:professional|personal|career|executive|profile|objective|resume) )?(?:about(?: me)?|objective|summary|profile|overview|statement|summary of qualifications)$/,
  experience:
    /^(?:(?:work|relevant|career|professional|industry|job|internship|previous|full time) )?(?:experience[s]?|employment(?: history)?|internship[s]?|work history|history|positions held|training)$/,
  projects:
    /^(?:(?:selected|technical|academic|relevant|key|personal|side|major|featured|software|recent|professional|open source) )?(?:project[s]?(?: experience)?|portfolio projects)$/,
  skills:
    /^(?:(?:key|technical|core|professional|relevant|hard|soft|additional|programming|computer) )?(?:skill[s]?(?: and (?:tools|technologies))?|competencies|expertise|technologies|toolkit|tech stack|skills matrix)$/,
  education:
    /^(?:education(?:al)?(?: background| and training| and qualifications| qualifications?)?|academic (?:background|details|qualifications?|history)|academics|qualifications)$/,
  credentials:
    /^(?:awards?|achievements?|licenses?|certifications?|certificates?|honors?|honours?|credentials?|accomplishments?)(?: and (?:awards?|achievements?|certifications?|certificates?|honors?|honours?|recognition))?$/,
  custom:
    /^(?:(?:selected |peer-reviewed )?publications|research(?: experience)?|teaching(?: experience)?|(?:board(?: and advisory)?|advisory board) (?:service|leadership|positions|memberships)|leadership(?: experience)?|volunteering|volunteer (?:work|experience|service)|community service|patents|grants|presentations|fellowships|licensure)$/,
  contact: /^(?:contact(?: details| information)?|personal details|links|profiles)$/,
  other:
    /^(?:interests?|(?:spoken |foreign )?languages|hobbies|(?:relevant )?coursework|additional information|extracurricular activities)$/,
}
type Group = keyof typeof headings | 'header'
export function heading(label: string) {
  if (label.length > 72) return
  const title = label
    .trim()
    .toLowerCase()
    .replace(/\s*\((?:continued|cont\.?)\)$/, '')
    .replace(/^\d{1,2}[.)\s-]+/, '')
    .replace(/[:\s]+$/, '')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .replace(/^(?:[a-z]{1,2} ){2,}[a-z]{1,2}$/, (s) => s.replaceAll(' ', ''))
  if (projectHeadings.some((s) => s.toLowerCase() === title)) return 'projects'
  if (careerHeading.test(title)) return 'experience'
  return (Object.keys(headings) as (keyof typeof headings)[]).find((k) => headings[k].test(title))
}

export const displayLink = (s: string) => s.replace(/^https?:\/\//i, '').replace(/\/$/, '')
export const sameLink = (a: string, b: string) => linkKey(a) === linkKey(b)
const baseLink = (s: string) => linkKey(s.split(/[?#]/, 1)[0])
const contact =
  /@|https?:\/\/|(?:www\.|linkedin\.|github\.)|\+?\d(?:[\s().-]*\d){7}|\b[\w-]+\.(?:com|net|org|me|dev|io|co|in)\b/i

function parseHeader(r: Resume, rows: ImportLine[], contacts: ImportLine[]) {
  const header = rows.slice()
  if (header.length && /^(?:curriculum vitae|resume|résumé)$/i.test(header[0].text)) header.shift()
  const first = header[0]
  if (first && !contact.test(first.text.split(/\s*[|·\t]\s*/)[0])) {
    const parts = first.text.split(/\s*[|·\t]\s*/)
    r.name = parts.shift()!.replace(/^name\s*:\s*/i, '')
    if (parts.length) header[0] = { ...first, text: parts.join(' | ') }
    else header.shift()
  }
  const info: string[] = []
  const summary: string[] = []
  const addContact = (s: string) => {
    const value = s.replace(/^(?:tel|phone|mobile|email|e-mail|location|address)\s*:\s*/i, '').trim()
    if (value && !info.some((v) => sameLink(v, value))) info.push(value)
  }
  for (const row of [...header, ...contacts]) {
    const fields = contactItems(row.text)
    const linked = row.links ?? []
    if (
      contact.test(row.text) ||
      fields.some((s) => profileLabel.test(s)) ||
      linked.length ||
      contacts.includes(row)
    ) {
      const used = new Set<string>()
      for (const field of fields) {
        const matchField = (u: string) =>
          sameLink(u, field) || (Boolean(normalizeGithubUrl(field)) && baseLink(u) === baseLink(field))
        const url = linked.find(
          (u) =>
            matchField(u) ||
            (profileLabel.test(field) &&
              new URL(u).hostname.toLowerCase().includes(field.toLowerCase())),
        )
        const target =
          url ??
          (/^(portfolio|website|blog|web)$/i.test(field)
            ? linked.find(
                (u) =>
                  !used.has(u) &&
                  !fields.some(
                    (f) =>
                      profileLabel.test(f) &&
                      new URL(u).hostname.toLowerCase().includes(f.toLowerCase()),
                  ),
              )
            : undefined)
        if (target) used.add(target)
        if (target && (profileLabel.test(field) || matchField(target))) addContact(target)
        else addContact(normalizeGithubUrl(field) ?? field)
      }
      for (const url of linked)
        if (!used.has(url) && [...info, url].join(' | ').length <= 500) addContact(url)
    } else if (!r.role && !summary.length && row.text.length <= 100 && !/[.!?]$/.test(row.text)) {
      r.role = row.text.replace(/^(?:role|title)\s*:\s*/i, '')
    } else summary.push(row.text)
  }
  r.contact = info.join(' | ')
  return summary
}

// Extract date ranges only at the edges so a result like “cut churn in 2024”
// stays in its bullet. Support numeric months, abbreviated months and open ends.
const date = String.raw`(?:(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s,'’-]+|(?:0?[1-9]|1[0-2])[./-]))?(?:19|20)\d{2}`
const range = date + String.raw`\s*(?:[-–—−]|to)\s*(?:${date}|present|now|current|ongoing|today|to date|till date)`
const atEnd = new RegExp(String.raw`(?:^|[\s|,(])(${range})\)?$`, 'i')
const atStart = new RegExp(String.raw`^(${range})(?=\s|[|,])`, 'i')
const singleYear = new RegExp(
  String.raw`(?:^|[\s|,(])((?:(?:expected|anticipated|graduating|est\.?)\s+)?${date})\)?$`,
  'i',
)
// Month names in a separate date column need not be English. Requiring
// two years and a range separator avoids eating ordinary job titles.
const datedColumn =
  /(?:^|\t)(\p{L}{3,18}\.?\s+(?:19|20)\d{2}\s*[-–—−]\s*\p{L}{3,18}\.?\s+(?:19|20)\d{2})$/u
export function dateParts(text: string, education: boolean) {
  const match =
    text.match(datedColumn) ??
    text.match(atEnd) ??
    text.match(atStart) ??
    (education ? text.match(singleYear) : null)
  if (!match) return { body: text, dates: '' }
  return {
    body: text.replace(match[0], '').replace(/^[\s,|:·–—-]+|[\s,|:·–—-]+$/g, ''),
    dates: match[1],
  }
}
const projectLabel =
  /\(\s*(?:live|link|demo|code|github|source|website|repo|preview)[^)]{0,16}\s*\)|[-–—] .{0,24}project$/i
const titleLink =
  /\s*(?:\(\s*(?:live(?: demo| link)?|demo|github|repository|repo|website|source code|link|code|preview)\s*\)|\|\s*(?:live(?: demo| link)?|demo|github|repository|repo|website|source code|link|code|preview)(?=\s*(?:\||$)))/gi
const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const stripBullet = (s: string) => s.replace(bullet, '').trim()
const linkLabelPrefix = /^(?:github|repo|repository|code|source|link|url)\s*:\s*/i
function reference(row: ImportLine) {
  if (row.links?.length) return row.links[0]
  const raw = row.text.match(
    /(?:^|[\s|])(https?:\/\/[^\s|]+|(?:www\.)?github\.com\/[^\s|<>()[\]"']+)$/i,
  )?.[1]
  if (!raw) return undefined
  const url = safeLink(raw) ? raw : normalizeGithubUrl(raw)
  return url && safeLink(url) ? url : undefined
}
function isLinkOnlyLine(text: string, url: string) {
  return sameLink(text.replace(/\s+/g, ''), url) || sameLink(text.replace(linkLabelPrefix, ''), url)
}
function stripMatchingLink(text: string, url: string) {
  const escaped = displayLink(url).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text
    .replace(new RegExp(String.raw`\s*\|\s*(?:https?:\/\/)?(?:www\.)?${escaped}\/?(?=\s|$)`, 'i'), '')
    .replace(new RegExp(String.raw`(?:^|\s)(?:https?:\/\/)?(?:www\.)?${escaped}\/?(?=\s|$)`, 'i'), ' ')
}
function append(entry: Entry, text: string) {
  if (text) entry.details = [entry.details, clean(text)].filter(Boolean).join('\n')
}

// PDF link annotations repeat on every physical line. Collapse fragments
// only when their text reconstructs the annotated target, never by width alone.
function joinLinkRows(rows: ImportLine[]) {
  const result: ImportLine[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const start = i
    const url = row.links?.[0]
    let text = row.text
    if (url && !sameLink(text, url) && linkKey(url).startsWith(linkKey(text))) {
      for (let j = i + 1; j < rows.length && rows[j].links?.[0] === url; j++) {
        text += rows[j].text
        if (!sameLink(text, url)) continue
        i = j
        break
      }
    }
    result.push(start === i ? row : { ...row, text })
  }
  return result
}

// A company can head several dated promotions. Only fold an otherwise
// empty company row if the roles span the same years without any gaps.
function groupPromotions(entries: Entry[]) {
  const result: Entry[] = []
  const years = /^(\d{4})\s*[-–—]\s*(present|\d{4})$/i
  for (let i = 0; i < entries.length; i++) {
    const company = entries[i]
    const span = company.dates.match(years)
    if (
      !span ||
      company.details ||
      company.subtitle ||
      company.link ||
      !/\b(?:corp(?:oration)?|inc|llc|ltd|limited|gmbh|plc)\.?$/i.test(company.title)
    ) {
      result.push(company)
      continue
    }
    let end = span[2].toLowerCase()
    const roles: Entry[] = []
    for (let j = i + 1; j < entries.length; j++) {
      const role = entries[j]
      const dates = role.dates.match(years)
      if (!dates || dates[2].toLowerCase() !== end || role.subtitle || !role.details) break
      roles.push({ ...role, subtitle: company.title })
      end = dates[1]
      if (end === span[1]) break
    }
    if (roles.length >= 2 && end === span[1]) {
      result.push(...roles)
      i += roles.length
    } else result.push(company)
  }
  return result
}

function parseEntries(input: ImportLine[], section: (typeof sections)[number], studio = false) {
  const rows = joinLinkRows(input)
  const entries: Entry[] = []
  const projects = section === 'projects'
  const education = section === 'education'
  for (const [i, row] of rows.entries()) {
    const last = entries.at(-1)
    const isBullet = bullet.test(row.text)
    let text = stripBullet(row.text)
    if (!text) continue
    const url = reference(row)
    if (last && !isBullet && (row.subtitle || row.links?.length)) {
      // A long entry header can carry its references on the subtitle line
      // or on one or more lines of their own. Verify each visible caption.
      const columns = text.split('\t')
      const captions = new Set(row.links?.map((u) => linkCaption(u).toLowerCase()))
      while (columns.length && captions.has(columns.at(-1)!.trim().replace(/ \d+$/, '').toLowerCase()))
        columns.pop()
      if (!columns.length || (row.subtitle && !last.subtitle && !last.details)) {
        if (columns.length) last.subtitle = clean(columns.join(' '))
        const urls = [
          ...new Set(
            [last.link, ...(last.extraLinks ?? []), ...(row.links ?? [])].filter(
              (u): u is string => !!u,
            ),
          ),
        ]
        if (urls.length) last.link = urls[0]
        if (urls.length > 1) last.extraLinks = urls.slice(1, 6)
        continue
      }
    }
    if (last && url && !last.details && !last.subtitle && url === last.link) {
      // A right-aligned citation can share the second line with the venue.
      const parts = text.split('\t')
      const captions = new Set(row.links?.map((u) => linkCaption(u).toLowerCase()))
      while (parts.length > 1 && captions.has(parts.at(-1)!.trim().toLowerCase())) parts.pop()
      if (parts.length === 1 && parts[0] !== text) {
        last.subtitle = clean(parts[0])
        continue
      }
    }
    if (last && url && isLinkOnlyLine(text, url)) {
      if (!last.link) last.link = url
      else if (![last.link, ...(last.extraLinks ?? [])].some((u) => sameLink(u, url)))
        last.extraLinks = [...new Set([...(last.extraLinks ?? []), url])].slice(0, 5)
      continue
    }
    // Word exports separate the entry title and year with a middle dot.
    // Keep a year in the title unless it has a clear date separator.
    const separateYear = /(?:\t|\s[·|]\s+)(?:19|20)\d{2}$|\s+\((?:19|20)\d{2}\)$/.test(text)
    const { body, dates } =
      !isBullet || education || !last
        ? dateParts(text, education || separateYear)
        : { body: text, dates: '' }
    if (last && dates && !last.dates && !body) {
      last.dates = dates
      continue
    }

    // Some templates put each project on a single bullet, e.g.
    // “• Project name – Built …”. Split on the final descriptive dash.
    const compact = projects && isBullet ? body.match(/^(.{1,120})\s+[-–—]\s+(.{18,})$/) : null
    const titleLike = !isBullet && body.length <= 160 && !/[.!?]$/.test(body)
    const nextRow = rows[i + 1]
    const nextUrl = nextRow && reference(nextRow)
    const followedByLink = nextUrl && isLinkOnlyLine(nextRow.text, nextUrl)
    // A pipe on the line below a dated or linked project commonly separates
    // its discipline and tools. It does not start a second, empty project.
    const metadataLine =
      last &&
      (last.link || last.dates) &&
      !last.details &&
      !last.subtitle &&
      !dates &&
      !url &&
      bullet.test(nextRow?.text ?? '')
    const projectStart =
      projects &&
      !metadataLine &&
      titleLike &&
      ((followedByLink && !!last?.details) || !!url || /\s\|\s/.test(body) || projectLabel.test(body))
    const followedByBullet = titleLike && !!last?.details && bullet.test(rows[i + 1]?.text || '')
    const followedByEmployer =
      !studio &&
      section === 'experience' &&
      titleLike &&
      !dates &&
      !!last?.details &&
      !!nextRow &&
      !bullet.test(nextRow.text) &&
      /(?:\s·\s|\b(?:llc|corp|inc|ltd)\b)/i.test(nextRow.text) &&
      atEnd.test(nextRow.text)
    const companyDate =
      dates &&
      last &&
      !last.dates &&
      !last.subtitle &&
      !last.details &&
      (!education || /\b(?:university|college|institute|school)\b/i.test(body))
    if (
      !last ||
      (dates && !companyDate) ||
      compact ||
      projectStart ||
      followedByBullet ||
      followedByEmployer
    ) {
      const entry = emptyEntry()
      entry.dates = dates
      const title = compact?.[1] ?? body
      const pieces = title.split(projects ? /\t/ : /\t|\s+\|\s+/)
      if (url && pieces.length > 1) {
        // Multiple right-aligned link labels can be separate PDF columns.
        const captions = new Set(row.links?.map((u) => linkCaption(u).toLowerCase()))
        while (
          pieces.length > 1 &&
          captions.has(pieces.at(-1)!.trim().replace(/ \d+$/, '').toLowerCase())
        )
          pieces.pop()
        const label = pieces.at(-1)!.trim()
        const labels = label.split(/\s*\|\s*/)
        // A link column often contains only short labels such as GitHub | Demo.
        // The URL itself is portable. All additional targets remain in review.
        if (
          pieces.length > 1 &&
          (isLinkOnlyLine(label, url) ||
            (projects &&
              labels.length <= (row.links?.length ?? 0) &&
              labels.every((s) =>
                /^(?:github|repository|demo|live|website|code|youtube|preview|snapshots|drive|source|blog|link|docs?|video|slides|paper|portfolio|case study|project link|gitlab)$/i.test(
                  s,
                ),
              )))
        )
          pieces.pop()
      }
      const first = pieces.shift()!
      // A plain-text export may retain a link caption but no annotation.
      // Do not print "Project | GitHub" as the name or guess a target.
      const primary = projects && url ? stripMatchingLink(first, url) : first
      entry.title =
        clean(projects && !studio ? primary.replace(titleLink, '') : primary) || clean(primary)
      if (projects && !entry.dates) {
        const year = entry.title.match(/\s+\(((?:19|20)\d{2})\)$/)
        if (year) {
          entry.title = entry.title.slice(0, year.index).trim()
          entry.dates = year[1]
        }
      }
      entry.subtitle = pieces.join(' · ')
      if (url) {
        entry.link = url
        const more = [...new Set(row.links)].filter((u) => u !== url).slice(0, 5)
        if (more.length) entry.extraLinks = more
      }
      if (compact) append(entry, compact[2])
      entries.push(entry)
    } else if (!last.title && !isBullet) last.title = clean(body)
    else if (
      !last.subtitle &&
      !last.details &&
      !isBullet &&
      body.length <= 100 &&
      !/[.!?]$/.test(body)
    ) {
      last.subtitle = clean(body)
      if (dates) last.dates = dates
    } else append(last, body)
  }
  return section === 'experience' && !studio ? groupPromotions(entries) : entries
}

export function mapRows(lines: ImportLine[], design?: PdfDesign): Resume {
  const r: Resume = { ...blank(), ...design?.settings }
  const labeled = new Map<(typeof customKeys)[number], ImportLine[]>()
  const groups: Partial<Record<Group, ImportLine[]>> = {}
  let current: Group = 'header'
  const extra = new Map<string, ImportLine[]>()
  let custom: ImportLine[] | undefined
  for (const row of lines) {
    const text = row.text.trim()
    if (!text) continue
    if (row.sectionKey && design) {
      const field = row.sectionKey
      const original = sectionName(r, field)
      const customKey = customKeys.find((k) => k === field)
      if (customKey) {
        current = 'custom'
        custom = labeled.get(customKey) ?? []
        labeled.set(customKey, custom)
      } else current = field as Group
      if (customKey || original.toLowerCase() !== text.toLowerCase()) {
        const alias =
          field === 'projects'
            ? projectHeadings.find((s) => s.toLowerCase() === text.toLowerCase())
            : undefined
        r.titles = { ...r.titles, [field]: alias ?? text }
      }
      continue
    }
    const colon = text.indexOf(':')
    const inline = colon > 0 && colon < 60 && !bullet.test(text)
    const prefix = inline ? heading(text.slice(0, colon)) : undefined
    let section: Group | undefined =
      heading(text) ?? (row.sectionTitle ? 'custom' : prefix)
    if (section === 'other') section = 'custom'
    if (prefix === 'other' && (design || current === 'education' || current === 'experience') && !row.sectionTitle)
      section = undefined
    if (section === 'projects') {
      const name = projectHeadings.find((s) => s.toLowerCase() === text.toLowerCase())
      if (name) r.titles = { ...r.titles, projects: name }
    }
    if (
      section === 'experience' &&
      !inline &&
      !r.titles?.experience &&
      text.length <= 40 &&
      careerHeading.test(text.toLowerCase().replace(/\s*&\s*/g, ' and ')) &&
      /leadership/i.test(text)
    )
      r.titles = { ...r.titles, experience: text }
    // Single words such as Research and Leadership are also ordinary skills.
    if (
      current === 'skills' &&
      !row.sectionTitle &&
      ((inline && !!text.slice(colon + 1).trim()) ||
        (section === 'custom' &&
          /^(research|leadership|teaching)$/i.test(text) &&
          text !== text.toUpperCase()))
    )
      section = undefined
    if (section) {
      current = section
      if (section === 'custom') {
        const label = (inline ? text.slice(0, colon) : text).replace(/^\d+[.)\s-]+/, '').trim()
        if (extra.size + labeled.size < customKeys.length || extra.has(label)) {
          custom = extra.get(label) ?? []
          extra.set(label, custom)
        } else {
          current = 'other'
          ;(groups.other ??= []).push({ text })
          continue
        }
      }
      if (!inline || !text.slice(colon + 1).trim()) continue
    }
    ;(current === 'custom' && custom ? custom : (groups[current] ??= [])).push({
      ...row,
      text: section ? text.slice(colon + 1).trim() : text,
    })
  }
  for (const [key, rows] of labeled) r[key] = parseEntries(rows, 'projects', !!design)
  const free = customKeys.filter((k) => !labeled.has(k))
  for (const [i, [label, rows]] of [...extra].entries()) {
    const key = free[i]
    if (!key) {
      ;(groups.other ??= []).push({ text: label }, ...rows)
      continue
    }
    r[key] = parseEntries(rows, 'projects')
    r.titles = { ...r.titles, [key]: label }
  }
  const summary = parseHeader(r, groups.header ?? [], groups.contact ?? [])
  r.summary = clean([...summary, ...(groups.summary ?? []).map((row) => row.text)].join(' '))
  for (const key of sections) r[key] = parseEntries(groups[key] ?? [], key, !!design)
  for (const row of groups.skills ?? []) {
    const skill = clean(stripBullet(row.text))
    if (!skill) continue
    const category = /^[\p{L}][\p{L}\d &+,/().-]{0,80}:\s/u.test(skill)
    const separator = !r.skills ? '' : category ? '\n' : /[,;:]$/.test(r.skills) ? ' ' : ' · '
    r.skills += separator + skill
  }
  // Beyond the six named sections, retain the heading with its content
  // for review rather than treating miscellaneous facts as qualifications.
  if (groups.other?.length)
    r.summary = [r.summary, ...groups.other.map(row => row.text)].filter(Boolean).join('\n')
  const extras = groups.credentials ?? []
  if (extras.length)
    r.credentials = extras
      .map((row) => {
        const url = row.links?.find(safeLink)
        const text = clean(
          stripBullet(
            url ? row.text.replace(/\t(?:certificate|credential|verify|view|link)$/i, '') : row.text,
          ),
        )
        if (url && text && (r.credentialLinks?.length ?? 0) < 20)
          (r.credentialLinks ??= []).push({ text, url })
        return text
      })
      .filter(Boolean)
      .join('\n')
  return design ? r : groupIssuers(r)
}
export function textLines(source: string): ImportLine[] {
  return source
    .split(/\r\n?|\n/)
    .map((text) => ({ text: text.replace(/ {4,}/g, '\t').trim() }))
    .filter((row) => row.text)
}
export function mapText(source: string) {
  return mapRows(textLines(source))
}
