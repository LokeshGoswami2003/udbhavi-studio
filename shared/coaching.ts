import type { Message } from './resume.ts'

export type Work = 'experience' | 'projects'
export type CoachTarget =
  | { kind: 'field'; field: 'name' | 'role' | 'contact' | 'skills' | 'summary' }
  | {
      kind: 'entry'
      section: Work | 'education'
      index: number
      field: 'title' | 'dates' | 'subtitle' | 'link'
    }
  | {
      kind: 'bullet'
      section: Work
      index: number
      line?: number
      issue: 'action' | 'detail' | 'duplicate' | 'length'
    }

export type CoachStep = {
  id: string
  target: CoachTarget
  label: string
  question: string
  why: string
  hint: string
  example: string
  quote?: string
}
export type Coaching = {
  step?: CoachStep
  handled: string[]
  noMetrics?: boolean
  // Some follow-ups already answer the user’s question. Keep the focus for their next reply.
  followUp?: boolean
  // Only standalone proposals can be rebuilt against the saved version.
  canRevise?: boolean
}

// A clarification or layout check can sit between a proposal and its decision.
// A new question or a changed document ends that context.
export function pendingCoachIndex(messages: Message[], version?: number) {
  const index = messages.findLastIndex((m) => m.from === 'studio' && (m.change || m.coach?.step))
  const item = messages[index]
  if (
    !item?.change ||
    !item.coach?.step ||
    item.status ||
    (version !== undefined && item.base !== version)
  )
    return -1
  return index
}

// The server alone authors the focus of each question. A saved edit in any
// chat invalidates the previous question, just as it invalidates a proposal.
export function activeCoaching(messages: Message[], version?: number) {
  const last = messages.at(-1)
  if (!last?.coach?.step || last.change || last.status || last.from !== 'studio') return
  if (version !== undefined && last.base !== version) return
  return last.coach
}

export const dutyOpening =
  /^(?:(?:I|we)\s+)?(?:(?:was|were|am|are)\s+)?(?:responsible for|worked on|helped (?:out )?with|involved in|tasked with|participated in|assisted (?:on|with))\b/i
export const genericOpening =
  /^(?:(?:I am|I'm|I’m) )?(?:(?:an?|very|highly) )*(?:passionate|hard[- ]working|results[- ](?:oriented|driven)|motivated|dynamic|detail[- ]oriented|dedicated|seeking|enthusiastic|self[- ]starter)\b/i
