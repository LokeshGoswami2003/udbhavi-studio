import type { Message, Project, Resume } from './resume.ts'

export const readinessRequest = 'Is my résumé ready to send?'
export const maxCoachingNote = 300
export const priorityRequest = 'Show me a preview with my best points for this job first.'
export const fitRequest = 'How well do I match this job?'
export const designRequest = 'Design a layout around my experience. Keep every word and show me a preview.'
export const maxThreads = 30
export const maxChatMessages = 100
// Reserve space for the applicant's message and the coach's reply together.
// A guided start or a review may have left an odd number of messages.
export const chatFull = (count: number) => count + 2 > maxChatMessages
export const summaryPreview = 'Show me a new summary for this job before saving.'
export const selectionMarker = '\nSelected PDF text: '
export const maxSelectionLength = 1600

// A later manual save, restore or edit in any chat ends this pair of
// shortcuts. Older work remains available in version history.
export function editShortcut(message: Message, version: number) {
  if (message.from !== 'studio' || !message.change || message.base === undefined) return
  const applied = message.reappliedAt ?? message.base + 1
  if (message.status === 'applied' && applied === version) return 'undo'
  if (message.status === 'undone' && applied + 1 === version) return 'redo'
}

export function editCommand(text: string) {
  const command = text
    .trim()
    .match(
      /^(?:(?:please|can you|could you|would you)\s+)*(undo|redo)(?: (?:it|that|this|(?:my |the |your )?(?:last |previous )?(?:edit|change)|that (?:edit|change)))?(?:,? please)?[.!?]*$/i,
    )
  return command?.[1].toLowerCase() as 'undo' | 'redo' | undefined
}

// Use the same action as the visible review buttons. A short “yes” might
// be an answer to a side question, so require an explicit decision.
export function reviewDecision(text: string) {
  if (/\?\s*$/.test(text) && !/^\s*(?:(?:can|could|would) you|please)\b/i.test(text)) return
  const command = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .replace(/^(?:(?:can|could|would) you |please )/, '')
    .replace(/,? please$/, '')
    .trim()
  if (
    /^(?:no(?:pe)?[, ]+)?(?:please )?(?:keep (?:the |my )?(?:original|previous version)|don['’]?t save(?: it| this)?|do not save(?: it| this)?|cancel|skip(?: this)?|discard(?: it| this| that| (?:the |this |that )?(?:change|draft|preview|suggestion))?)$/.test(
      command,
    )
  )
    return false
  if (
    /^(?:(?:yes|yep|looks good|sounds good)[,!. ]+)?(?:please )?(?:(?:apply|save)(?: it| this| that| (?:the |this |that )?(?:changes?|draft|version|edit|suggestion))?|(?:keep|use) (?:it|this|that)(?: version| one)?)$/.test(
      command,
    )
  )
    return true
}

// Keep the stored transcript readable and compatible with older chats. Only
// the text before the first marker can carry instructions or new evidence.
export function splitSelection(message: string) {
  const marker = selectionMarker.trimEnd()
  const index = message.indexOf(marker)
  if (index < 0) return { instruction: message }
  const text = message.slice(index + marker.length).trim()
  return {
    instruction: message.slice(0, index).trim(),
    selection: text.startsWith('“') && text.endsWith('”') ? text.slice(1, -1).trim() : text,
  }
}

// Only these public milestones travel to the browser. Model drafts remain private
// to the request until the final version has been checked and saved.
export const chatStages = {
  reading: 'Reading your résumé…',
  thinking: 'Kimi is thinking…',
  retrying: 'Kimi is busy. Trying again…',
  rendering: 'Laying out your changes…',
  revising: 'Fine-tuning the edit…',
  reviewing: 'Checking the PDF…',
  arranging: 'Balancing the pages…',
  refining: 'Adjusting the layout…',
  checking: 'Checking the final pages…',
  reconnecting: 'Checking whether your reply was saved…',
} as const

export type ChatStage = keyof typeof chatStages
export type ChatControls = {
  onFailure?: (retryable: boolean) => void
  progress?: (stage: ChatStage) => void
  onDelta?: (delta: string) => void
  onResetStream?: () => void
  signal?: AbortSignal
  allowImages?: boolean
}
export type ChatEvent =
  | { stage: ChatStage }
  | { delta: string }
  | { resetStream: true }
  | { project: Project }
  | { error: string; status: number; resetAt?: number }

/**
 * Incrementally extracts the top-level JSON `"text"` string value from partial
 * model output so the UI can stream natural prose without exposing JSON syntax,
 * edit plans, or unverified tool payloads.
 */
export class JsonTextStream {
  private buf = ''
  private mode: 'seek' | 'value' | 'done' = 'seek'
  private pos = 0
  private readonly keyPattern = /"text"\s*:\s*"/g

  push(chunk: string): string {
    if (this.mode === 'done' || !chunk) return ''
    this.buf += chunk
    if (this.mode === 'seek') {
      // Only match `"text": "` inside the root object prefix (before edits/resume blobs).
      const match = this.keyPattern.exec(this.buf)
      if (!match) return ''
      const prefix = this.buf.slice(0, match.index)
      if (!/^\s*(?:```(?:json)?\s*)?\{\s*(?:"(?:edits|suggestion|reviewLayout|pagePlan)"\s*:\s*[^,]+,\s*)?$/i.test(prefix)) {
        // Guard against matching a nested `"text"` field inside edits/resume.
        if (prefix.length > 2000) this.mode = 'done'
        return ''
      }
      this.pos = match.index + match[0].length
      this.mode = 'value'
    }
    let out = ''
    while (this.pos < this.buf.length) {
      const ch = this.buf[this.pos]
      if (ch === '"') {
        this.mode = 'done'
        this.pos++
        break
      }
      if (ch === '\\') {
        if (this.pos + 1 >= this.buf.length) break
        const next = this.buf[this.pos + 1]
        if (next === 'u') {
          if (this.pos + 6 > this.buf.length) break
          const hex = this.buf.slice(this.pos + 2, this.pos + 6)
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCharCode(parseInt(hex, 16))
            this.pos += 6
            continue
          }
        }
        const map: Record<string, string> = {
          '"': '"',
          '\\': '\\',
          '/': '/',
          b: '\b',
          f: '\f',
          n: '\n',
          r: '\r',
          t: '\t',
        }
        out += map[next] ?? next
        this.pos += 2
        continue
      }
      out += ch
      this.pos++
    }
    return out
  }
}

export const chatStream = 'application/x-ndjson'
export function canPrioritize(r: Resume) {
  return (['experience','projects'] as const).some(key => r[key].some(e => e.details.split('\n').filter(s => s.trim()).length > 1))
}
