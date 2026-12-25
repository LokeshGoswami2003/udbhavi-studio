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
  Pine: '#1F5B4D',
  Ink: '#20282c',
  Cobalt: '#234C92',
  Plum: '#693254',
  Clay: '#95391E',
  Teal: '#086568',
}
export const faces = ['Serif', 'Sans'] as const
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
    style: 'rule',
    head: 'center',
    order: career,
    gap: 0.85,
    margin: 44,
  },
  Campus: {
    groups: ['Early career', 'Research'],
    forWhom: 'Students & freshers',
    accent: 'Ink',
    font: 'Sans',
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
    font: 'Sans',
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
    font: 'Sans',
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
    style: 'band',
    head: 'inset',
    order: ['projects', 'skills', 'education', 'experience', 'summary', 'credentials'],
    gap: 0.87,
    margin: 38,
  },
}

export function recommend(role: string, early = false): Template {
  if (/nurs|medic|clinic|dentist|therap|health|pharm/i.test(role)) return 'Care'
  if (/research|scientist|professor|phd|lab\b/i.test(role)) return 'Research'
  if (/graphic|illustrat|brand|art director/i.test(role)) return 'Studio'
  if (/ux|artist|design|creative/i.test(role)) return 'Portfolio'
  if (/engineer|developer|software|programmer|web|data|cloud|devops/i.test(role))
    return early ? 'Launch' : 'Blueprint'
  if (early || /student|graduate|intern\b|fresher/i.test(role)) return 'Campus'
  if (/financ|account|audit|bank/i.test(role)) return 'Ledger'
  if (/director|chief|manager|head of/i.test(role)) return 'Executive'
  return 'Editorial'
}
