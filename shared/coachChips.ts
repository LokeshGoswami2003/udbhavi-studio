import { dutyOpening, genericOpening } from './coaching.ts'
import { maxSelectionLength, selectionMarker } from './chat.ts'
import { entryKeys, type Resume } from './resume.ts'

export type AuditTip = {
  id: string
  label: string
  detail: string
} & ({ field: string } | { prompt: string })

const cleanBullet = (line: string) => line.trim().replace(/^[•●▪◦\-–]\s+/, '')
const snippet = (line: string, max = 74) => {
  const s = cleanBullet(line)
  if (s.length <= max) return s
  const end = s.lastIndexOf(' ', max - 1)
  return s.slice(0, end >= max / 2 ? end : max - 1).trimEnd() + '…'
}

// Keep imported text out of the instruction. The same checks as a selected
// PDF passage limit a rewrite to this line. Longer lines open in Edit.
const lineAction = (line: string, request: string, field: string) =>
  line.length > maxSelectionLength
    ? { field }
    : { prompt: request + selectionMarker + '“' + line + '”' }

/**
 * Compute concrete, zero-AI-call observations from the applicant's actual résumé
 * so the empty chat feels specific and immediately useful on first load.
 */
export function auditResume(r: Resume): AuditTip[] {
  const tips: AuditTip[] = []

  const hasEmail = /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i.test(r.contact)
  const hasPhone = r.contact.match(/\+?\d(?:[\d ().-]{5,}\d)/g)?.some(p => p.replace(/\D/g, '').length >= 7)
  if (!hasEmail && !hasPhone) {
    tips.push({
      id: 'contact',
      label: 'Add contact details',
      detail: 'An email address or phone number is enough.',
      field: 'contact',
    })
  }

  // Give each line at most one suggestion, even if it is also long.
  let suggestedLine = ''
  outer: for (const key of entryKeys(r)) {
    for (let i = 0; i < (r[key]?.length ?? 0); i++) {
      const entry = r[key]![i]
      const lines = entry.details.split('\n').map(cleanBullet).filter(Boolean)
      for (const line of lines) {
        if (dutyOpening.test(line)) {
          suggestedLine = line
          tips.push({
            id: 'duty-' + key + '-' + i,
            label: 'Make this line stronger',
            detail: '“' + snippet(line) + '”',
            ...lineAction(line, 'Rewrite this line to show what I did. Keep the facts the same.', key + '.' + i + '.details'),
          })
          break outer
        }
      }
    }
  }

  const summaryWords = r.summary.trim().split(/\s+/).filter(Boolean).length
  if (summaryWords > 45) {
    tips.push({
      id: 'summary-long',
      label: 'Shorten my summary',
      detail: 'It’s ' + summaryWords + ' words. A shorter opening can help your strongest work stand out.',
      prompt: 'Shorten my summary to about 30 words. Keep the facts and numbers the same.',
    })
  } else if (r.summary.trim() && genericOpening.test(r.summary.trim())) {
    tips.push({
      id: 'summary-generic',
      label: 'Give my summary a stronger opening',
      detail: 'Start with something you’ve done, in your own words.',
      prompt: 'Start my summary with a specific example from my work.',
    })
  }

  // Flag an overly long bullet (>180 chars) if we still have room.
  if (tips.length < 3) {
    outerLong: for (const key of entryKeys(r)) {
      for (const [i, entry] of (r[key] ?? []).entries()) {
        const long = entry.details
          .split('\n')
          .map(cleanBullet)
          .find((l) => l.length > 180 && l !== suggestedLine)
        if (long) {
          tips.push({
            id: 'long-' + key,
            label: 'Shorten this line',
            detail: '“' + snippet(long) + '”',
            ...lineAction(long, 'Shorten this line without losing any facts or numbers.', key + '.' + i + '.details'),
          })
          break outerLong
        }
      }
    }
  }

  if (!r.summary.trim() && (r.experience.length || r.projects.length) && tips.length < 3) {
    tips.push({
      id: 'no-summary',
      label: 'Try a short summary',
      detail: 'Introduce yourself in a sentence or two.',
      prompt: 'Show me a short summary based on the experience in my résumé.',
    })
  }

  if (!r.skills.trim() && tips.length < 3) {
    tips.push({
      id: 'no-skills',
      label: 'Highlight my skills',
      detail: 'Show which skills you’ve used in your work.',
      prompt: 'Help me list the skills I’ve already shown in my résumé.',
    })
  }

  return tips.slice(0, 3)
}
