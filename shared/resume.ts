import { z } from 'zod'
import { templates, accents, faces, blocks, designs } from './templates.ts'
const line = z
  .string()
  .max(240)
  .regex(/^[^\r\n]*$/)
export const entry = z.object({
  title: line,
  subtitle: line,
  dates: line,
  details: z.string().max(4000),
  link: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(1200)]).optional(),
})

export { templates } from './templates.ts'
export const accentSchema = z.enum(
  Object.keys(accents) as [keyof typeof accents, ...(keyof typeof accents)[]],
)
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
    earlyCareer: z.boolean().optional(),
    credentials: z.string().max(1800).optional(),
    accent: accentSchema.optional(),
    typeface: z.enum(faces).optional(),
    lead: z.enum(blocks).optional(),
    template: z.enum(templates),
    compact: z.boolean(),
  })
  .strict()
  .refine((r) => JSON.stringify(r).length < 32000, 'This document is too long.')
export type Resume = z.infer<typeof schema>
export type Entry = z.infer<typeof entry>
export const sections = ['experience', 'projects', 'education'] as const
export const labels = {
  name: 'Name',
  role: 'Professional title',
  contact: 'Contact details',
  summary: 'Summary',
  experience: 'Experience',
  projects: 'Projects',
  education: 'Education',
  skills: 'Skills',
  credentials: 'Awards & certifications',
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
        'Created visual identities, responsive websites and component libraries for early-stage technology companies.',
    },
  ],
  projects: [
    {
      title: 'Open Patterns',
      subtitle: '',
      dates: '2023 – Present',
      details:
        'Maintain an open library of accessible interface patterns with examples for keyboard and screen reader users.',
    },
  ],
  education: [
    {
      title: 'BFA in Interaction Design',
      subtitle: 'California College of the Arts',
      dates: '2013 – 2017',
      details: '',
    },
  ],
  skills:
    'Design systems, product strategy, user research, prototyping, interaction design, accessibility, Figma, FigJam, HTML & CSS',
}
export type Change = {
  field:
    | 'summary'
    | 'role'
    | 'skills'
    | 'compact'
    | 'template'
    | 'details'
    | 'accent'
    | 'typeface'
    | 'lead'
    | 'projectDetails'
  value: string
  index?: number
}
export type Layout = { pages: number; fill: number[]; splits: number; warnings: string[] }
export type Reply = {
  text: string
  change?: Change
  impact?: { from: number; to: number; note?: string }
}
export type Message = Reply & {
  from: 'you' | 'studio'
  status?: 'applied' | 'discarded' | 'outdated'
  before?: string
  base?: number
}
export type Thread = { id: string; title: string; messages: Message[] }
export type Project = { id: string; title: string; version: number; resume: Resume; threads: Thread[] }
export type Session = {
  account: { name: string; email: string } | null
  bedrock: boolean
  projects: { id: string; title: string }[]
}
export type Version = { version: number; reason: string; created: number }
export function readField(r: Resume, c: Change) {
  if (c.field === 'accent') return r.accent ?? designs[r.template].accent
  if (c.field === 'typeface') return r.typeface ?? designs[r.template].font
  if (c.field === 'lead') return r.lead ?? designs[r.template].order[0]
  if (c.field === 'projectDetails') return r.projects[c.index ?? 0]?.details ?? ''
  if (c.field === 'details') return r.experience[c.index ?? 0]?.details ?? ''
  if (c.field === 'compact') return r.compact ? 'Compact' : 'Regular'
  return r[c.field]
}
export function applyChange(r: Resume, c: Change): Resume {
  const next = structuredClone(r)
  if (c.field === 'details') next.experience[c.index ?? 0].details = c.value
  else if (c.field === 'compact') next.compact = c.value === 'Compact'
  else if (c.field === 'projectDetails') next.projects[c.index ?? 0].details = c.value
  else if (c.field === 'template')
    return schema.parse({
      ...next,
      template: c.value,
      accent: undefined,
      typeface: undefined,
      lead: undefined,
    })
  else if (c.field === 'accent' || c.field === 'typeface' || c.field === 'lead')
    return schema.parse({ ...next, [c.field]: c.value })
  else next[c.field] = c.value
  return schema.parse(next)
}
export const demoEdit: Reply = {
  text: 'I put design systems up front and cut the summary from 37 words to 24. Here’s my suggestion.',
  change: {
    field: 'summary',
    value:
      'Senior product designer with 7 years of experience building design systems and digital products. I partner with engineers and researchers to simplify complex tools.',
  },
}
export function demoThread(): Message[] {
  return [
    { from: 'you', text: 'Can you tighten my summary and highlight my design systems work?' },
    { from: 'studio', ...demoEdit, before: sample.summary, base: 1 },
  ]
}
