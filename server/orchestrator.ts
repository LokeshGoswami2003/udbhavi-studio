import {
  applyChange,
  readField,
  templates,
  type Resume,
  type Reply,
  type Message,
  type Layout,
} from '../shared/resume.ts'
import { accents, blocks, recommend } from '../shared/templates.ts'
import { questions } from '../shared/guide.ts'
import { compose } from './pdf.ts'
import { localEdit, bedrockEdit } from './assistant.ts'

// Keep exact commands, layout checks and missing-field questions available
// even if the user runs out of AI requests. Only the model path uses quota.
function command(r: Resume, q: string, layout: Layout): Reply | undefined {
  const pages = layout.pages
  if (/^(?:set|change|update)\s+(?:my |the )?(summary|title|role|skills)\s*(?:to\s+|:)/i.test(q))
    return localEdit(r, q, pages)
  if (
    /what.*missing|missing (?:info|details|fields)|complete my|guide me|fill (?:in )?the gaps/i.test(q)
  ) {
    const [next] = questions(r)
    return {
      text: next
        ? next.title + ' ' + next.why + ' Open “Fill gaps” to save the answer.'
        : 'The key fields are filled. Review your contact details, dates and links before exporting.',
    }
  }
  if (
    /^(?:please )?(?:check|review|audit|analyze|analyse).{0,22}(?:layout|format|page|spacing)|^how many pages|^is (?:it|my resume|my résumé) overflowing/i.test(
      q,
    )
  ) {
    return {
      text: [
        pages === 1 ? 'Your PDF fits on one A4 page.' : 'Your PDF spans ' + pages + ' pages.',
        'Page space used — ' + layout.fill.map((n) => n + '%').join(', ') + '.',
        ...layout.warnings,
        pages > 1 && !r.compact
          ? 'Try “Fit to one page” to test smaller spacing before applying it.'
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    }
  }
  if (
    /\b(?:fit (?:my |this |the )?(?:résumé |resume |it )?(?:on |to |onto |into )?(?:a |one |1 )?page|one.page|compact spacing|tighter spacing|regular spacing|normal spacing|compact layout)\b/i.test(
      q,
    )
  ) {
    if (pages === 1 && /fit|one.page/i.test(q) && !/compact/i.test(q))
      return { text: 'This draft already fits on one page. I kept your current spacing.' }
    if (r.compact && !/regular|normal/i.test(q))
      return {
        text: 'You are already using compact spacing. Trim the longest bullet or keep the extra page for readability.',
      }
    return localEdit(r, q, pages)
  }
  if (/\b(recommend|suggest|choose)\b.*\b(template|layout)\b/i.test(q)) {
    return {
      text: 'This layout prioritizes the sections most relevant to your target role.',
      change: { field: 'template', value: recommend(r.role, !r.experience.length) },
    }
  }
  const selected = templates.find((t) => new RegExp('\\b' + t + '\\b', 'i').test(q))
  if (
    selected &&
    (/^(?:use|switch|change|apply|try|select)\b|template|layout/i.test(q) ||
      q.toLowerCase() === selected.toLowerCase())
  )
    return {
      text: 'Switch to ' + selected + ' with its default styling. Your content stays intact.',
      change: { field: 'template', value: selected },
    }
  if (
    /color|colour|accent|heading|theme|^(?:use|try|switch to) (?:green|pine|plum|teal|cobalt|blue|black|ink|clay|navy|purple|orange)\b/i.test(
      q,
    )
  ) {
    const palette: Record<string, string> = {
      green: 'Pine',
      blue: 'Cobalt',
      black: 'Ink',
      purple: 'Plum',
      orange: 'Clay',
      navy: 'Cobalt',
      ...Object.fromEntries(Object.keys(accents).map((c) => [c.toLowerCase(), c])),
    }
    const color = Object.keys(palette).find((c) => new RegExp('\\b' + c + '\\b', 'i').test(q))
    if (color)
      return {
        text: 'Update the accent color on your current template.',
        change: { field: 'accent', value: palette[color] },
      }
  }
  if (/\b(serif|sans)\b/i.test(q))
    return {
      text: 'Change the typography without replacing the template.',
      change: { field: 'typeface', value: /sans/i.test(q) ? 'Sans' : 'Serif' },
    }
  const first = blocks.find((b) => new RegExp('\\b' + b + '\\b', 'i').test(q))
  if (first && /\b(first|top|lead with)\b/i.test(q)) {
    if (!r[first]?.length)
      return {
        text: 'That section is empty. Add your ' + first + ' in Edit, then I can move it to the top.',
      }
    return {
      text: 'Move ' + first + ' to the top and preserve the other sections.',
      change: { field: 'lead', value: first },
    }
  }
  return undefined
}

export async function suggest(
  r: Resume,
  request: string,
  history: Message[],
  invoke?: () => void,
): Promise<Reply> {
  const { layout } = await compose(r)
  let reply = command(r, request.trim(), layout)
  if (!reply) {
    if (invoke) {
      invoke()
      reply = await bedrockEdit(r, request, history, layout)
    } else reply = localEdit(r, request, layout.pages)
  }
  const c = reply.change
  if (!c) return reply
  if (c.field === 'lead' && !r[c.value as (typeof blocks)[number]]?.length)
    return { text: 'That section is empty. Add details before moving it to the top.' }
  if (readField(r, c) === c.value) return { text: 'Your résumé already matches that change.' }
  const next = applyChange(r, c)
  const after = (await compose(next)).layout
  const note =
    after.pages > layout.pages
      ? 'This change adds a page.'
      : after.pages > 1 && c.field === 'compact'
        ? 'Still ' + after.pages + ' pages after tightening. No content was removed.'
        : after.warnings.find((w) => !layout.warnings.includes(w))
  return { ...reply, impact: { from: layout.pages, to: after.pages, note } }
}
