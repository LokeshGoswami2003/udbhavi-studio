import { emptyEntry, entryKeys, labels, sectionName, type Resume, type Entry } from './resume.ts'
import { designs, earlyCareerRole } from './templates.ts'

type Simple = 'name' | 'role' | 'contact' | 'summary' | 'skills' | 'credentials'
type Section = 'experience' | 'projects' | 'education'
type Answer = { key: string; label: string; hint: string; long?: boolean; limit: number }
export type Question = {
  id: string
  title: string
  why: string
  fields: Answer[]
  save: (a: Record<string, string>) => Resume
}
export const earlyCareer = (r: Resume) =>
  r.earlyCareer ?? (designs[r.template].groups.includes('Early career') || earlyCareerRole(r.role))

export function questions(r: Resume): Question[] {
  const todo: Question[] = []
  const early = earlyCareer(r)
  function simple(key: Simple, title: string, why: string, hint: string) {
    if (r[key]?.trim()) return
    todo.push({
      id: key,
      title,
      why,
      fields: [
        {
          key,
          label: labels[key],
          hint,
          long: ['skills', 'summary', 'credentials'].includes(key),
          limit: { name: 240, role: 240, summary: 2500, contact: 500, skills: 1800, credentials: 1800 }[
            key
          ],
        },
      ],
      save: (a) => ({ ...r, [key]: a[key] }),
    })
  }
  simple(
    'name',
    'What name should appear on your résumé?',
    'Use the name you want a recruiter to see.',
    'Full name',
  )
  simple(
    'role',
    'Which role are you targeting?',
    'A specific role helps us recommend a layout.',
    'e.g. Frontend developer',
  )
  simple(
    'contact',
    'How can someone reach you?',
    'An email is enough. Add a portfolio or city if useful, separated by |.',
    'you@example.com | portfolio.example.com',
  )
  const keys: Section[] = early
    ? ['education', 'projects', 'experience']
    : ['experience', 'projects', 'education']
  for (const section of keys) {
    const edu = section === 'education',
      project = section === 'projects'
    const entries = r[section]
    if (!entries.length) {
      if (section === 'experience' && early) continue
      if (
        project &&
        !early &&
        r.experience.length &&
        !['Portfolio', 'Studio', 'Blueprint'].includes(r.template)
      )
        continue
    }
    for (const [i, entry] of (entries.length ? entries : [emptyEntry()]).entries()) {
      const prompt: Record<Exclude<keyof Entry, 'link' | 'extraLinks'>, [string, string]> = {
        title: edu
          ? ['Degree or course', 'e.g. BSc in Computer Science']
          : project
            ? ['Project', 'e.g. Campus library app']
            : ['Job title', 'e.g. Support analyst'],
        subtitle: edu ? ['Institution', 'School or university'] : ['Organization', 'Company or team'],
        dates: ['Dates', edu ? 'Graduation year' : 'e.g. 2024 – Present'],
        details: [
          'What you did',
          project
            ? 'What did you build or design? Who used it?'
            : 'One contribution per line. Include a result if known.',
        ],
      }
      const fields: Answer[] = []
      const needed: Exclude<keyof Entry, 'link' | 'extraLinks'>[] = edu
        ? ['title', 'subtitle', 'dates']
        : project
          ? ['title', 'details']
          : ['title', 'subtitle', 'dates', 'details']
      for (const key of needed)
        if (!entry[key].trim())
          fields.push({
            key,
            label: prompt[key][0],
            hint: prompt[key][1],
            long: key === 'details',
            limit: key === 'details' ? 4000 : 240,
          })
      if (!fields.length) continue
      todo.push({
        id: section + i,
        title: entry.title
          ? 'What else should we include for ' + entry.title + '?'
          : edu
            ? 'Where did you study?'
            : project
              ? 'What project are you proud of?'
              : 'What was your latest role?',
        why: edu
          ? 'A course or training program also works.'
          : project
            ? 'Personal projects and coursework count.'
            : 'Internships, freelance and volunteer work count too.',
        fields,
        save: (a) => {
          const rows = entries.slice()
          rows[i] = { ...entry, ...a }
          return { ...r, [section]: rows }
        },
      })
    }
  }
  simple(
    'skills',
    'Which skills do you use?',
    'Include tools or methods you can discuss in an interview.',
    'List skills separated by commas',
  )
  if (['Care', 'Research', 'Ledger', 'Blueprint'].includes(r.template))
    simple(
      'credentials',
      'Any credentials or awards to add?',
      'Only include earned credentials. Skip this if it does not apply.',
      'Certification, issuing body and year',
    )
  simple(
    'summary',
    'How would you introduce yourself?',
    'Use a sentence or two about your focus and strongest work. You can skip this and ask the assistant later.',
    'I specialize in…',
  )
  return todo
}

// Keep the prompt and the field it updates together. Prefer whichever role
// or project is still missing an outcome, and never choose an education date.
export function detailTarget(r: Resume) {
  const entries = (['experience', 'projects'] as const)
    .flatMap((section) => r[section].map((entry, index) => ({ entry, section, index })))
    .filter(({ entry }) => entry.title.trim() && entry.details.length < 3800)
  return (
    entries.find(({ entry }) => entry.details.split('\n').filter((line) => line.trim()).length < 2) ??
    entries.find(({ entry }) => !/[0-9]/.test(entry.details)) ??
    entries[0]
  )
}

export function contentQuestion(r: Resume) {
  const item = detailTarget(r)?.entry
  if (!item) return 'Add a project, placement or role. What did you build and who used it?'
  const title = item.title.slice(0, 65)
  if (!item.details.trim())
    return 'What did you do on “' + title + '”, how did you do it and who used your work?'
  return /\d/.test(item.details)
    ? 'What was another challenge you handled in “' + title + '”, and how did you solve it?'
    : 'For “' +
        title +
        '”, what changed for users, the team or the business? Include a number if you know it.'
}

export function longestBullet(r: Resume) {
  let result:
    | {
        section: ReturnType<typeof entryKeys>[number]
        index: number
        line: number
        value: string
        label: string
      }
    | undefined
  for (const section of entryKeys(r))
    for (const [index, item] of r[section]!.entries()) {
      let number = 0
      for (const [line, raw] of item.details.split('\n').entries()) {
        const value = raw.trim().replace(/^[•●▪◦\-–]\s+/, '')
        if (!value) continue
        number++
        if (value.length <= 180 || (result && value.length <= result.value.length)) continue
        const title = item.title.trim().slice(0, 55) || sectionName(r, section) + ' ' + (index + 1)
        result = { section, index, line, value, label: '“' + title + '”, bullet ' + number }
      }
    }
  return result
}

export function replaceBullet(
  r: Resume,
  target: NonNullable<ReturnType<typeof longestBullet>>,
  text: string,
) {
  const next = structuredClone(r)
  const item = next[target.section]![target.index]
  const lines = item.details.split('\n')
  lines[target.line] = text
  item.details = lines.join('\n')
  return next
}
