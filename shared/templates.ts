export const templates = [
  'Editorial',
  'Modern',
  'Classic',
  'Campus',
  'Blueprint',
  'Studio',
  'Executive',
  'Research',
  'Portfolio',
  'Ledger',
  'Care',
  'Launch',
] as const
export type Template = (typeof templates)[number]
export const categories = [
  'All',
  'Early career',
  'Experienced',
  'Technology',
  'Creative',
  'Business',
  'Research',
  'Healthcare',
] as const
export type Category = (typeof categories)[number]
export const accents = {
  Ink: '#141414',
  Cobalt: '#1B5096',
  Pine: '#185345',
  Plum: '#62395D',
  Clay: '#923F29',
  Teal: '#076064',
}
export const lineSpacings = ['Auto', '1.15', '1.25', '1.35', '1.45'] as const
export const sectionGaps = ['Auto', '6', '9', '12', '15', '18'] as const
export const faces = ['Serif', 'Sans', 'Humanist'] as const
export const blocks = [
  'summary',
  'experience',
  'projects',
  'education',
  'skills',
  'credentials',
] as const
export type Block = (typeof blocks)[number]

type Design = {
  groups: Category[]
  forWhom: string
  accent: keyof typeof accents
  font: (typeof faces)[number]
  style: 'rule' | 'underline' | 'flag' | 'stripe' | 'number' | 'band' | 'plain' | 'double'
  head: 'left' | 'center' | 'bar' | 'inset' | 'panel' | 'line'
  order: Block[]
  gap: number
  margin: number
}
const career: Block[] = ['summary', 'experience', 'projects', 'education', 'skills', 'credentials']
const grad: Block[] = ['education', 'skills', 'projects', 'experience', 'summary', 'credentials']
const engineer: Block[] = ['summary', 'skills', 'experience', 'projects', 'education', 'credentials']
const creative: Block[] = ['summary', 'projects', 'experience', 'skills', 'education', 'credentials']
export const designs: Record<Template, Design> = {
  Editorial: {
    groups: ['Experienced', 'Creative'],
    forWhom: 'Product & communications',
    accent: 'Pine',
    font: 'Sans',
    style: 'rule',
    head: 'left',
    order: career,
    gap: 1,
    margin: 44,
  },
  Modern: {
    groups: ['Technology', 'Business'],
    forWhom: 'Technology & operations',
    accent: 'Cobalt',
    font: 'Sans',
    style: 'flag',
    head: 'bar',
    order: career,
    gap: 0.91,
    margin: 42,
  },
  Classic: {
    groups: ['Experienced', 'Business'],
    forWhom: 'Consulting & management',
    accent: 'Ink',
    font: 'Serif',
    style: 'underline',
    head: 'center',
    order: career,
    gap: 0.85,
    margin: 44,
  },
  Campus: {
    groups: ['Early career', 'Research'],
    forWhom: 'Students & freshers',
    accent: 'Ink',
    font: 'Humanist',
    style: 'underline',
    head: 'center',
    order: grad,
    gap: 0.82,
    margin: 36,
  },
  Blueprint: {
    groups: ['Technology', 'Experienced'],
    forWhom: 'Software & data engineers',
    accent: 'Ink',
    font: 'Humanist',
    style: 'underline',
    head: 'center',
    order: engineer,
    gap: 0.76,
    margin: 35,
  },
  Studio: {
    groups: ['Creative'],
    forWhom: 'Graphic & brand designers',
    accent: 'Clay',
    font: 'Sans',
    style: 'number',
    head: 'panel',
    order: creative,
    gap: 0.88,
    margin: 43,
  },
  Executive: {
    groups: ['Experienced', 'Business'],
    forWhom: 'Leadership & strategy',
    accent: 'Plum',
    font: 'Serif',
    style: 'double',
    head: 'line',
    order: career,
    gap: 0.83,
    margin: 40,
  },
  Research: {
    groups: ['Research', 'Early career'],
    forWhom: 'Academia & lab work',
    accent: 'Cobalt',
    font: 'Serif',
    style: 'plain',
    head: 'center',
    order: ['education', 'projects', 'credentials', 'experience', 'skills', 'summary'],
    gap: 0.82,
    margin: 42,
  },
  Portfolio: {
    groups: ['Creative', 'Technology'],
    forWhom: 'UX, visual & web designers',
    accent: 'Plum',
    font: 'Sans',
    style: 'stripe',
    head: 'inset',
    order: creative,
    gap: 0.9,
    margin: 41,
  },
  Ledger: {
    groups: ['Business', 'Experienced'],
    forWhom: 'Finance & accounting',
    accent: 'Cobalt',
    font: 'Sans',
    style: 'band',
    head: 'line',
    order: ['summary', 'credentials', 'experience', 'education', 'skills', 'projects'],
    gap: 0.83,
    margin: 39,
  },
  Care: {
    groups: ['Healthcare', 'Experienced'],
    forWhom: 'Nurses & clinical staff',
    accent: 'Teal',
    font: 'Humanist',
    style: 'rule',
    head: 'panel',
    order: ['summary', 'credentials', 'skills', 'experience', 'education', 'projects'],
    gap: 0.86,
    margin: 40,
  },
  Launch: {
    groups: ['Early career', 'Technology'],
    forWhom: 'Internships & bootcamps',
    accent: 'Pine',
    font: 'Sans',
    style: 'flag',
    head: 'inset',
    order: ['projects', 'skills', 'education', 'experience', 'summary', 'credentials'],
    gap: 0.87,
    margin: 38,
  },
}

// The writer and the formatting UI share these with the renderer. The writer
// never needs to infer the meaning of a template from its marketing name.
export const briefs: Record<Template, string> = {
  Blueprint:
    'Engineering. Group specific languages, systems and tools on labeled skill lines. Give projects a concise stack subtitle. Show the component built, technical choice and evidence such as latency, scale or reliability.',
  Classic:
    'Traditional chronology. Use the position for the title, employer and location for the subtitle, and a separate date range. Give the strongest roles the most evidence. Use a compact skills list.',
  Campus:
    'Education first. Put the degree, institution and dates in separate fields. Place grades, relevant coursework and distinctions under that degree. Show internships, leadership and substantive projects. Avoid a generic final objective.',
  Launch:
    'Project-led early career. Start with complete projects, their stack, individual contribution and how they were tested or used. Include work history and relevant learning. Avoid a second introduction at the bottom.',
  Executive:
    'Leadership. Lead with business remit, scope and the most relevant results. Separate board service from employment. Distinguish personal decisions from organization-wide outcomes.',
  Editorial:
    'Experience first after a short profile. Start each role with its most consequential result. Follow with the actual decisions, craft and collaboration. Keep skill categories clear.',
  Modern:
    'Professional experience. Emphasize ownership, complexity, decisions, delivery and operational impact. Group tools by purpose. Keep employer and location separate from the title.',
  Research:
    'Academic. Education, research and publications take priority. Separate teaching from research and publications. Preserve author order, venue, year, publication status and grant details. Avoid duplicate citations or an objective at the bottom.',
  Studio:
    'Creative practice. Emphasize selected work, audience, medium, concept and role in delivery. Separate client names and project titles. Keep portfolio targets.',
  Portfolio:
    'Case studies. Use the project title, then discipline or client as subtitle. Show the problem, research or design decision and supported result. Keep the case study link on its entry.',
  Ledger:
    'Finance. Show relevant qualifications early. Keep period, reporting unit, currency and basis points explicit. Distinguish budgets managed from savings delivered.',
  Care: 'Clinical. Put licensure, expiry dates, credentials and specialties up front. Distinguish placements from employment. Keep wards and scope of practice accurate. Exclude patient identifiers.',
}

export function suggestedForNotes(text: string): Template {
  const start = text.slice(0, 450)
  if (
    /\b(?:backend|full[ -]?stack|frontend|mern|sre|devops|platform engineer|software|web developer)\b/i.test(
      start,
    )
  )
    return 'Blueprint'
  if (/\b(?:C[EFOT]O|VP|SVP|vice president|chief|executive director)\b/i.test(start)) return 'Executive'
  if (/\b(?:postdoc|doctoral|ph\.?d\.?|publications)\b/i.test(start)) return 'Research'
  if (/\b(?:RN|ICU|registered nurse)\b/i.test(start)) return 'Care'
  return recommend(start)
}

export const earlyCareerRole = (role: string) =>
  /\b(?:junior|student|graduate|intern|fresher|entry[ -]level|trainee)\b/i.test(role)

export function recommend(role: string, early = earlyCareerRole(role)): Template {
  if (/nurs|medic|clinic|dentist|therap|health|pharm/i.test(role)) return 'Care'
  if (/research|scientist|professor|phd|lab\b/i.test(role)) return 'Research'
  if (/graphic|illustrat|brand|art director/i.test(role)) return 'Studio'
  if (/ux|artist|design|creative/i.test(role)) return 'Portfolio'
  if (/engineer|developer|software|programmer|web|data|cloud|devops/i.test(role))
    return early ? 'Launch' : 'Blueprint'
  if (early) return 'Campus'
  if (/financ|account|audit|bank/i.test(role)) return 'Ledger'
  if (/consult|attorney|lawyer|legal|administrat/i.test(role)) return 'Classic'
  if (/systems? analyst|operations|support|business analyst|information technology/i.test(role)) return 'Modern'
  if (/director|chief|manager|head of/i.test(role)) return 'Executive'
  return 'Editorial'
}
