import { emptyEntry, labels, type Resume, type Entry } from './resume.ts'
import { designs } from './templates.ts'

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
export function questions(r: Resume): Question[] {
  const todo: Question[] = []
  const early =
    r.earlyCareer ??
    (designs[r.template].groups.includes('Early career') ||
      /student|graduate|intern\b|fresher/i.test(r.role))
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
      const prompt: Record<Exclude<keyof Entry, 'link'>, [string, string]> = {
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
      const needed: Exclude<keyof Entry, 'link'>[] = edu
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
