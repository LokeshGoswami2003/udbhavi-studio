import { labels, lists, sectionName, type Resume } from '../shared/resume.ts'
import type { z } from 'zod'

export const shortcutKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

const fields: Record<string,string> = {
  title:'Title', subtitle:'Organization and location', dates:'Dates', details:'Details',
  link:'Reference link', extraLinks:'Additional links', credentialLinks:'Certificate links',
}

export function fieldIssue(r: Resume, issue: z.core.$ZodIssue) {
  const [key, index, sub] = issue.path.map(String)
  const list = lists.find(k => k === key)
  const label = list
    ? sectionName(r,list) + (index ? ' ' + (Number(index)+1) : '') + (sub ? ' · ' + fields[sub] : '')
    : key === 'titles' ? 'Section heading' : fields[key] ?? labels[key as keyof typeof labels] ?? 'Résumé'
  let path = issue.path.slice(0,3).join('.')
  if (key === 'credentialLinks') path = 'credentialLinks.' + index
  if (!path && issue.message.includes('heading')) {
    const missing=lists.find(k=>k.startsWith('custom') && !!r[k] && !r.titles?.[k])
    if (missing) path='titles.'+missing
  }
  const reason = issue.code === 'too_big'
    ? 'Use at most ' + issue.maximum + (issue.origin === 'array' ? ' items.' : ' characters.')
    : sub === 'link' || sub === 'extraLinks' || key === 'credentialLinks'
      ? 'Enter a complete http:// or https:// link, or remove it.'
      : key === 'titles' || issue.message.includes('heading')
        ? 'Give the section a short heading.'
        : path ? 'Check this field for line breaks or missing text.' : 'Shorten the document before saving.'
  return { label, path, reason }
}

export function focusField(path: string, selected?: string) {
  requestAnimationFrame(() => {
    const root = document.querySelector('dialog[open] .fields') ?? document.querySelector('.edit-scroll .fields')
    const target = root?.querySelector<HTMLElement>('[data-field="' + CSS.escape(path) + '"]')
    if (!target) return
    const details = target.closest('details')
    if (details) details.open = true
    const input = target.matches('section') ? target.querySelector<HTMLElement>('summary, input, button') : target
    input?.focus({preventScroll:true})
    if (selected && (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement)) {
      const index = input.value.indexOf(selected)
      if (index >= 0) input.setSelectionRange(index, index + selected.length)
    }
    input?.scrollIntoView({ block:'center' })
  })
}
