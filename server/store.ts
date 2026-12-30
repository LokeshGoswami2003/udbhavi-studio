import { randomUUID, createHash } from 'node:crypto'
import { demoThread, type Project, type Resume, type Reply } from '../shared/resume.ts'

export class Problem extends Error {
  status: number
  resetAt?: number
  constructor(status: number, message: string, resetAt?: number) {
    super(message)
    this.status = status
    this.resetAt = resetAt
  }
}
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export const lifetime = 7 * 24 * 60 * 60 * 1000

export type ProjectOptions = {
  demo?: boolean
  review?: string
  kimiReview?: boolean
  opening?: Reply
  jobDescription?: string
  conversation?: Project['threads'][number]['messages']
  copyTurn?: { id: string; hash: string }
  originalId?: string
}
export function newProject(
  title: string,
  resume: Resume,
  {
    demo,
    review,
    kimiReview,
    opening,
    jobDescription,
    conversation,
    copyTurn,
    originalId,
  }: ProjectOptions = {},
) {
  const p: Project = {
    id: randomUUID(),
    title,
    resume,
    version: 1,
    ...(jobDescription && originalId && { jobCopy: true }),
    ...(copyTurn && { copyTurn }),
    ...(originalId && { originalId }),
    threads: [
      {
        id: randomUUID(),
        ...(jobDescription && { jobDescription }),
        title: demo
          ? 'Refine summary'
          : opening
            ? 'Build my résumé'
            : review
              ? 'Review draft'
              : 'New chat',
        ...(conversation && { revision: 1 }),
        messages:
          conversation ??
          (demo
            ? demoThread()
            : opening
              ? [{ from: 'studio', ...opening, base: 1 }]
              : review
                ? [{ from: 'studio', text: review, ...(kimiReview && { provider: 'kimi' as const }) }]
                : []),
      },
    ],
  }
  return p
}
export function nextProject(p: Project, reason?: string) {
  const next = reason ? structuredClone(p) : p
  if (reason) {
    next.version++
    for (const t of next.threads)
      for (const m of t.messages) if (m.change && !m.status) m.status = 'outdated'
  }
  return next
}
export function copyTitle(title: string, taken: Set<string>) {
  let name = title
  const [company, ...role] = title.split(' · ')
  for (let i = 2; taken.has(name.toLowerCase()); i++) {
    name = [company.slice(0, 65) + ' (' + i + ')', ...role].join(' · ').slice(0, 72)
  }
  return name
}
