import { z } from 'zod'
import type { Coaching } from './coaching.ts'
import { templates, accents, faces, blocks, designs, lineSpacings, sectionGaps } from './templates.ts'
export const maxDocumentPages = 12
const line = z
  .string()
  .max(240)
  .regex(/^[^\r\n]*$/)
export const entry = z.object({
  title: line,
  subtitle: line,
  dates: line,
  details: z.string().max(4000),
  extraLinks: z
    .array(z.url({ protocol: /^https?$/ }).max(1200))
    .max(5)
    .optional(),
  link: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(1200)]).optional(),
})

export { templates } from './templates.ts'
export const accentSchema = z.enum(
  Object.keys(accents) as [keyof typeof accents, ...(keyof typeof accents)[]],
)
export const customKeys = ['custom1', 'custom2', 'custom3', 'custom4', 'custom5', 'custom6'] as const
export const sectionKeys = [...blocks, ...customKeys] as const
export type SectionKey = (typeof sectionKeys)[number]
export const sections = ['experience', 'projects', 'education'] as const
export const lists = [...sections, ...customKeys] as const
export const headingName = line.trim().min(1).max(40)
// On a composed page the legacy template is only a fallback for older clients.
// These primitives, the typography and the section order describe the whole page.
export const structure = z.object({
  header: z.enum(['Open', 'Ruled', 'Panel', 'Bar']),
  sections: z.enum(['Stacked', 'Side labels']),
  entries: z.enum(['Stacked', 'Inline']),
}).strict()
const customRows = z.array(entry).max(15).optional()
export const schema = z
  .object({
    name: line,
    role: line,
    contact: z.string().max(500),
    summary: z.string().max(2500),
    experience: z.array(entry).max(15),
    projects: z.array(entry).max(15),
    education: z.array(entry).max(15),
    skills: z.string().max(1800),
    custom1: customRows,
    custom2: customRows,
    custom3: customRows,
    custom4: customRows,
    custom5: customRows,
    custom6: customRows,
    titles: z.partialRecord(z.enum(sectionKeys), headingName).optional(),
    earlyCareer: z.boolean().optional(),
    pageBreaks: z
      .array(
        z
          .string()
          .regex(
            /^(?:summary|skills|credentials|experience|education|projects|custom[1-6])\.(?:[0-9]|1[0-4])$/,
          ),
      )
      .min(1)
      .max(maxDocumentPages - 1)
      .optional(),
    credentials: z.string().max(1800).optional(),
    // Anchored by text so edits or reordering cannot put a certificate on a different achievement.
    credentialLinks: z
      .array(
        z.object({
          text: z.string().trim().min(1).max(1800),
          url: z.url({ protocol: /^https?$/ }).max(1200),
        }),
      )
      .max(20)
      .optional(),
    emphasis: z.enum(['Auto', 'Metrics', 'Skills', 'Off']).optional(),
    linkStyle: z.enum(['Labels', 'URLs']).optional(),
    linkColor: z.union([z.literal('Match'), accentSchema]).optional(),
    lineSpacing: z.enum(lineSpacings).optional(),
    sectionGap: z.enum(sectionGaps).optional(),
    accent: accentSchema.optional(),
    paperSize: z.enum(['A4', 'Letter']).optional(),
    bodySize: z.enum(['Auto', '9', '10', '11', '12']).optional(),
    margins: z.enum(['Auto', 'Narrow', 'Standard', 'Wide']).optional(),
    headings: z.enum(['Rule', 'Underline', 'Plain', 'Band', 'Template']).optional(),
    icons: z.enum(['Show', 'Hide']).optional(),
    alignment: z.enum(['Left', 'Center', 'Template']).optional(),
    order: z
      .array(z.enum(sectionKeys))
      .max(sectionKeys.length)
      .refine((items) => new Set(items).size === items.length && blocks.every((k) => items.includes(k)))
      .optional(),
    typeface: z.enum(faces).optional(),
    lead: z.enum(blocks).optional(),
    structure: structure.optional(),
    template: z.enum(templates),
    compact: z.boolean(),
  })
  .strict()
  .refine((r) => customKeys.every((k) => !r[k] || r.titles?.[k]), 'Give every custom section a heading.')
  .refine((r) => JSON.stringify(r).length < 32000, 'This document is too long.')
export type Resume = z.infer<typeof schema>
export type Entry = z.infer<typeof entry>
export const labels = {
  document: 'Résumé',
  name: 'Name',
  role: 'Professional title',
  contact: 'Contact details',
  summary: 'Summary',
  experience: 'Experience',
  projects: 'Projects',
  education: 'Education',
  skills: 'Skills',
  credentials: 'Awards & certifications',
  paperSize: 'Paper size',
  bodySize: 'Body size (pt)',
  margins: 'Margins',
  headings: 'Section headings',
  icons: 'Contact icons',
  emphasis: 'Bold highlights',
  linkStyle: 'Reference links',
  linkColor: 'Link color',
  lineSpacing: 'Line spacing',
  sectionGap: 'Space above sections (pt)',
  alignment: 'Header alignment',
  order: 'Section order',
  accent: 'Accent color',
  typeface: 'Typeface',
  lead: 'First section',
  template: 'Template',
  compact: 'Spacing',
}
export const emptyEntry = (): Entry => ({ title: '', subtitle: '', dates: '', details: '' })
export function blank(): Resume {
  return {
    name: '',
    role: '',
    contact: '',
    summary: '',
    experience: [],
    projects: [],
    education: [],
    skills: '',
    template: 'Editorial',
    compact: false,
  }
}

export const sample: Resume = {
  ...blank(),
  name: 'Maya Chen',
  role: 'Senior Product Designer',
  contact: 'San Francisco, CA | maya@example.com | maya.example.com | linkedin.com/in/maya-example',
  summary:
    'I’m a senior product designer with 7 years of experience working on design systems and digital products. I love working closely with engineers and researchers to create experiences that make complex tools easier for people to use.',
  experience: [
    {
      title: 'Senior Product Designer',
      subtitle: 'Forma  ·  San Francisco, CA',
      dates: '2022 – Present',
      details:
        'Led the redesign of a collaborative workspace used by 80,000 monthly active teams, increasing project creation by 28%.\nBuilt a design system of 120 accessible components with engineering partners, cutting handoff time by 35%.\nMentored three designers and introduced weekly critique sessions across four product teams.',
    },
    {
      title: 'Product Designer',
      subtitle: 'Northline  ·  Oakland, CA',
      dates: '2019 – 2022',
      details:
        'Redesigned onboarding for a financial planning app, lifting first-week activation from 54% to 72%.\nRan 24 customer interviews to identify friction in the account setup flow and tested prototypes with new customers.',
    },
    {
      title: 'Visual Designer',
      subtitle: 'Fieldwork Studio  ·  San Francisco, CA',
      dates: '2017 – 2019',
      details:
        'Created visual identities and responsive websites for early-stage technology companies.\nDocumented typography, color contrast and layout rules so client teams could maintain their sites after handoff.',
    },
  ],
  projects: [
    {
      title: 'Open Patterns',
      subtitle: 'Figma · HTML · CSS',
      dates: '2023 – Present',
      link: 'https://patterns.example.org',
      details:
        'Maintain an open library of accessible dialogs, menus and forms for keyboard and screen reader users.\nPaired each pattern with a working HTML example, expected focus order and a checklist for testing assistive technology.',
    },
  ],
  education: [
    {
      title: 'BFA in Interaction Design',
      subtitle: 'California College of the Arts',
      dates: '2013 – 2017',
      details: 'Thesis: Navigation patterns for public transit kiosks.',
    },
  ],
  skills:
    'Design: Design systems, product strategy, prototyping, interaction design, accessibility\nResearch: Customer interviews, usability testing, onboarding analysis\nTools: Figma, FigJam, HTML, CSS',
}
export type Change = {
  field:
    | 'document'
    | 'summary'
    | 'role'
    | 'skills'
    | 'compact'
    | 'template'
    | 'details'
    | 'paperSize'
    | 'bodySize'
    | 'margins'
    | 'headings'
    | 'icons'
    | 'emphasis'
    | 'linkStyle'
    | 'linkColor'
    | 'lineSpacing'
    | 'sectionGap'
    | 'alignment'
    | 'order'
    | 'accent'
    | 'typeface'
    | 'lead'
    | 'projectDetails'
  value: string
  index?: number
}
export type Layout = {
  pagePlans?: { starts: string[]; fill: number[] }[]
  pageStarts?: string[]
  pages: number
  fill: number[]
  splits: number
  warnings: string[]
  summaryLines?: number
  wordCount?: number
  availableLines?: number
  bulletCount?: number
  sectionNames?: string[]
  bodyPt?: number
  autoFit?: boolean
  overflowLines?: number
}
export type Reply = {
  text: string
  jobEvidence?: { requirement: string; source?: string; quote?: string; partial?: boolean }[]
  designOnly?: boolean
  chooseDestination?: boolean
  bulletClarification?: boolean
  change?: Change
  coach?: Coaching
  reviewOnly?: boolean
  impact?: { from: number; to: number; note?: string; continuation?: string }
}
export type Message = Reply & {
  from: 'you' | 'studio'
  // Keep the original proposal base stable when a saved edit is redone.
  reappliedAt?: number
  savedTitle?: string
  turnId?: string
  requestHash?: string
  provider?: 'kimi'
  status?: 'applied' | 'undone' | 'discarded' | 'outdated'
  before?: string
  base?: number
}
// Earlier offline sessions could end on a generic refusal. A deliberate retry
// replaces only that refusal and keeps the original user message once.
export function unansweredRequest(messages: Message[]) {
  const last = messages.at(-1)
  const previous = messages.at(-2)
  if (
    previous?.from === 'you' &&
    last?.from === 'studio' &&
    !last.provider &&
    !last.change &&
    last.text.startsWith('I’m not sure what you’d like to change.')
  )
    return previous.text
}
export type Thread = {
  id: string
  title: string
  messages: Message[]
  skipped?: string[]
  revision?: number
  coachingNote?: string
  jobDescription?: string
  contextStart?: number
}
export type Project = { rowRevision?: number; jobCopy?: boolean; originalId?: string; id: string; title: string; version: number; resume: Resume; threads: Thread[] }
export type ProjectSummary = Pick<Project, 'id' | 'title' | 'jobCopy'> & {
  updated?: number
  version?: number
  role?: string
  template?: Resume['template'] | null
  reviewThread?: string | null
  chats?: number
  sample?: number
}
export type SocialProvider = 'google' | 'github' | 'linkedin'
export type Session = {
  providers: SocialProvider[]
  emailAvailable: boolean
  linked: string[]
  visualReview?: boolean
  account: { name: string; email: string }
  bedrock: boolean
  projects: ProjectSummary[]
}
export type Version = { version: number; reason: string; created: number }
export const recoveryFields = [
  'summary',
  'role',
  'experience',
  'projects',
  'education',
  'skills',
  'credentials',
  'name',
  'contact',
] as const
export type RecoveryField = (typeof recoveryFields)[number]

// Use the same merge for the comparison and the actual restore. References
// belong to their section. Formatting always stays with the current version.
export function recoverField(current: Resume, saved: Resume, field: RecoveryField): Resume {
  if (field === 'credentials') {
    const { credentials, credentialLinks, ...rest } = current
    return {
      ...rest,
      ...(saved.credentials !== undefined && { credentials: saved.credentials }),
      ...(saved.credentialLinks && { credentialLinks: saved.credentialLinks }),
    }
  }
  return { ...current, [field]: saved[field] }
}
export function certificateLines(value?: string) {
  return [
    ...new Set(
      (value ?? '')
        .split('\n')
        .map((s) => s.trim().replace(/^[•●▪◦\-–]\s+/, ''))
        .filter(Boolean),
    ),
  ]
}
// Some extractors put an issuer on its own line. Keep independent awards
// separate and rebind the certificate hyperlink to the combined label.
export function groupIssuers(resume: Resume) {
  if (!resume.credentials?.includes('\n')) return resume
  const rows: string[] = []
  const renamed = new Map<string, string>()
  for (const line of resume.credentials.split('\n')) {
    const previous = rows.at(-1)
    if (previous && /(?:\b(?:19|20)\d{2}\b|certifi(?:ed|cate|cation)|practitioner)/i.test(previous) &&
        /^(?:issued by |issuer\s*:|[\p{L} &.'’-]{2,65}\b(?:institute|university|academy|college|foundation|association|council)$)/iu.test(line.trim()) &&
        !resume.credentialLinks?.some(ref => ref.text === line.trim())) {
      const combined = previous.trim() + ' · ' + line.trim()
      rows[rows.length - 1] = combined
      renamed.set(previous.trim(), combined)
    } else rows.push(line)
  }
  if (!renamed.size) return resume
  return {
    ...resume,
    credentials: rows.join('\n'),
    ...(resume.credentialLinks && { credentialLinks: resume.credentialLinks.map(ref =>
      ({ ...ref, text: renamed.get(ref.text) ?? ref.text })) }),
  }
}
// Retain the annotation for a single in-place correction. Reordering,
// deleting or replacing whole certificates requires explicit reassignment.
export function withCredentials(r: Resume, credentials: string): Resume {
  const next = { ...r, credentials }
  if (!r.credentialLinks?.length) return next
  const before = certificateLines(r.credentials),
    after = certificateLines(credentials)
  const changed = before.flatMap((line, i) => (line === after[i] ? [] : [i]))
  if (before.length !== after.length || changed.length !== 1) return next
  const i = changed[0]
  const old = before[i],
    value = after[i]
  if (!old || !value || after.includes(old) || before.includes(value)) return next
  const key = (s: string) => s.replace(/[^\p{L}]+/gu, '').toLowerCase()
  const sameLabel = key(old).length >= 3 && key(old) === key(value)
  const oneChange = (a: string, b: string) => {
    let start = 0
    while (start < a.length && a[start] === b[start]) start++
    return (
      Math.abs(a.length - b.length) <= 1 &&
      a.slice(start + 1) === b.slice(start + Number(a.length === b.length))
    )
  }
  if (
    sameLabel ||
    (Math.min(old.length, value.length) >= 4 &&
      (old.length >= value.length ? oneChange(old, value) : oneChange(value, old)))
  )
    next.credentialLinks = r.credentialLinks.map((link) =>
      link.text === old ? { ...link, text: value } : link,
    )
  return next
}

export function pageStartLabel(r: Resume, start: string) {
  const [field, index] = start.split('.')
  const key = field as SectionKey
  const entries = r[key]
  return (Array.isArray(entries) && entries[Number(index)]?.title) || sectionName(r, key)
}

export function sectionName(r: Resume, key: SectionKey) {
  if (r.titles?.[key]) return r.titles[key]
  if (r.structure) return key in labels ? labels[key as keyof typeof labels] : 'Custom section'
  if (key === 'skills' && ['Blueprint', 'Launch', 'Campus'].includes(r.template))
    return 'Technical Skills'
  if (key === 'credentials' && r.template === 'Blueprint') return 'Achievements & Certifications'
  if (key === 'credentials' && r.template === 'Care') return 'Licenses & Certifications'
  return key in labels ? labels[key as keyof typeof labels] : 'Custom section'
}
export function entryKeys(r: Resume) {
  return lists.filter((key) => r[key] !== undefined)
}
export function sectionOrder(r: Resume): SectionKey[] {
  const order: SectionKey[] = [...(r.order ?? (r.structure ? blocks : designs[r.template].order))].filter(
    (k) => r[k] !== undefined || k === 'credentials',
  )
  for (const k of customKeys) if (r[k] && !order.includes(k)) order.push(k)
  // A supplied introduction belongs above the main sections, including on
  // education- and project-first templates. Always honor an explicit order.
  if (!r.order && r.summary.trim() && order.indexOf('summary') > 0) {
    order.splice(order.indexOf('summary'), 1)
    order.unshift('summary')
  }
  return r.lead ? [r.lead, ...order.filter((s) => s !== r.lead)] : order
}
export function readField(r: Resume, c: Change) {
  if (c.field === 'document') return JSON.stringify(r)
  if (c.field === 'paperSize') return r.paperSize ?? 'A4'
  if (c.field === 'accent') return r.accent ?? 'Ink'
  if (c.field === 'order') return sectionOrder(r).join(', ')
  if (c.field === 'bodySize' || c.field === 'margins') return r[c.field] ?? 'Auto'
  if (c.field === 'emphasis') return r.emphasis ?? 'Auto'
  if (c.field === 'linkStyle') return r.linkStyle ?? 'Labels'
  if (c.field === 'linkColor') return r.linkColor ?? 'Match'
  if (c.field === 'lineSpacing' || c.field === 'sectionGap') return r[c.field] ?? 'Auto'
  if (c.field === 'icons') return r.icons ?? 'Show'
  if (c.field === 'headings' || c.field === 'alignment') return r[c.field] ?? 'Template'
  if (c.field === 'typeface') return r.typeface ?? (r.structure ? 'Sans' : designs[r.template].font)
  if (c.field === 'lead') return sectionOrder(r)[0]
  if (c.field === 'projectDetails') return r.projects[c.index ?? 0]?.details ?? ''
  if (c.field === 'details') return r.experience[c.index ?? 0]?.details ?? ''
  if (c.field === 'compact') return r.compact ? 'Compact' : 'Regular'
  return r[c.field]
}
export function automaticLayout(r: Resume): Resume {
  const next = { ...r, compact: false }
  delete next.pageBreaks
  delete next.margins
  delete next.bodySize
  delete next.lineSpacing
  delete next.sectionGap
  return next
}

export function restoreTemplate(r: Resume): Resume {
  const next = automaticLayout(r)
  delete next.structure
  for (const key of [
    'typeface',
    'headings',
    'accent',
    'icons',
    'alignment',
    'lead',
    'order',
    'emphasis',
    'linkStyle',
    'linkColor',
  ] as const)
    delete next[key]
  return next
}

// Review forms may have an unfinished URL or heading. Allow a template
// comparison without validating or rewriting that in-progress text.
export function withTemplate(r: Resume, template: Resume['template']): Resume {
  if (r.structure) return restoreTemplate({ ...r, template })
  if (r.template === template) return r
  const next = { ...r, template }
  delete next.pageBreaks
  for (const key of ['headings', 'alignment', 'order', 'typeface', 'lead'] as const) delete next[key]
  return next
}

export function applyChange(r: Resume, c: Change): Resume {
  if (c.field === 'document') return schema.parse(JSON.parse(c.value))
  const next = structuredClone(r)
  if (c.field === 'details') next.experience[c.index ?? 0].details = c.value
  else if (c.field === 'compact') next.compact = c.value === 'Compact'
  else if (c.field === 'projectDetails') next.projects[c.index ?? 0].details = c.value
  else if (c.field === 'template')
    return schema.parse(withTemplate(next, z.enum(templates).parse(c.value)))
  else if (c.field === 'order')
    return schema.parse({ ...next, lead: undefined, order: c.value.split(',').map((s) => s.trim()) })
  else if (
    c.field === 'paperSize' ||
    c.field === 'bodySize' ||
    c.field === 'margins' ||
    c.field === 'headings' ||
    c.field === 'icons' ||
    c.field === 'emphasis' ||
    c.field === 'linkStyle' ||
    c.field === 'linkColor' ||
    c.field === 'lineSpacing' ||
    c.field === 'sectionGap' ||
    c.field === 'alignment' ||
    c.field === 'accent' ||
    c.field === 'typeface' ||
    c.field === 'lead'
  )
    return schema.parse({ ...next, [c.field]: c.value })
  else next[c.field] = c.value
  return schema.parse(next)
}
export const demoEdit: Reply = {
  text: 'I led with design systems and replaced the general introduction with a result from your work at Forma.',
  change: {
    field: 'summary',
    value:
      'Senior product designer with 7 years of experience building design systems and digital products. Developed 120 accessible components with engineers at Forma, cutting handoff time by 35%.',
  },
}
export function demoThread(): Message[] {
  return [
    { from: 'you', text: 'Can you tighten my summary and highlight my design systems work?' },
    { from: 'studio', ...demoEdit, before: sample.summary, base: 1 },
  ]
}
