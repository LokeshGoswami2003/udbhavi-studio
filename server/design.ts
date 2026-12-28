import { z } from 'zod'
import { blocks, faces } from '../shared/templates.ts'
import {
  accentSchema, automaticLayout, schema, sectionKeys, sectionName, structure, type Resume,
} from '../shared/resume.ts'
import { designRequest } from '../shared/chat.ts'

// No content, code, links, coordinates or arbitrary styling cross this boundary.
// The renderer handles density and pagination after the model chooses the hierarchy.
export const composition = z.object({
  structure,
  order: z.array(z.enum(sectionKeys)).min(1).max(sectionKeys.length)
    .refine((keys) => new Set(keys).size === keys.length, 'Use each section only once.'),
  typeface: z.enum(faces),
  headings: z.enum(['Rule', 'Plain', 'Underline', 'Band']),
  alignment: z.enum(['Left', 'Center']),
  accent: accentSchema,
  emphasis: schema.shape.emphasis,
  margins: schema.shape.margins,
  lineSpacing: schema.shape.lineSpacing,
  sectionGap: schema.shape.sectionGap,
}).strict()

export function composeDesign(source: Resume, design: z.infer<typeof composition>): Resume {
  const next: Resume = {
    ...automaticLayout(source),
    ...design,
    order: [...new Set([...(source.summary.trim() ? ['summary' as const] : []), ...design.order, ...blocks])].filter(
      (key) => !key.startsWith('custom') || source[key] !== undefined,
    ),
  }
  delete next.lead
  // Keep user-visible section names, including names supplied by an old preset.
  for (const key of blocks) {
    const name = sectionName(source, key)
    if (source[key]?.length && name !== sectionName(next, key))
      next.titles = { ...next.titles, [key]: name }
  }
  return schema.parse(next)
}

export const designInstructions = [
  'Choose a bespoke design for this applicant. Do not choose a template. Return "design" as a top-level JSON object alongside the other requested keys.',
  'Required shape: {"structure":{"header":"Open","sections":"Stacked","entries":"Inline"},"order":["summary","experience","projects","skills","education","credentials"],"typeface":"Humanist","headings":"Rule","alignment":"Left","accent":"Ink"}. Choose each value for this specific content.',
  'Options: header Open|Ruled|Panel|Bar, sections Stacked|Side labels, entries Stacked|Inline, typeface Serif|Humanist|Sans, headings Rule|Underline|Plain|Band, alignment Left|Center, accent Ink|Pine|Cobalt|Teal|Clay|Plum. Side labels replace the heading decoration. Use Stacked sections for dense text or long section names. Prefer Inline entries when space is tight.',
  'Place any summary directly below the header, then the most persuasive evidence. Use each relevant section key once, including custom1 through custom6 if present. For a student, consider education or strong projects ahead of employment. Never use a section title as a key.',
  'Optional design keys: emphasis Auto|Off|Metrics|Skills, margins Auto|Narrow|Standard|Wide, lineSpacing Auto|1.15|1.25|1.35|1.45, sectionGap Auto|6|9|12|15|18. Use strings. Prefer automatic spacing unless the evidence suggests otherwise.',
].join('\n')

// Keep scoped edits and questions on the normal coaching path. A broad design
// invitation always produces a reviewable proposal, even with direct edits on.
export function requestsDesign(request: string) {
  const q = request.trim()
    .replace(/^(?:the |my |this )?(?:page|résumé|resume|cv) (?:looks|feels|is) (?:too |a bit )?(?:empty|sparse|plain|crowded|cramped)[.,! ]+/i, '')
    .replace(/^(?:kimi[, ]+)?(?:(?:can|could|would) you |please )+/i, '')
    .replace(/[?.!, ]+(?:please )?(?:keep (?:every word|all (?:the )?(?:words|text|content)) (?:exactly )?(?:as (?:it is|they are)|unchanged|the same)|without changing (?:any |the )?(?:words|wording|content|text))[.!? ]*$/i, '')
  // Style adjectives are preferences for Kimi, never a fixed preset. Keep
  // compound content requests on the normal editing path.
  const styleWord = '(?:more|way|much|a lot|a bit|slightly|really|clean|cleaner|cleanest|nice|nicer|better|sharp|sharper|crisp|crisper|fresh|fresher|neat|neater|sleek|sleeker|prettier|professional|simple|simpler|modern|minimal(?:ist)?|elegant|classic|polished|compact|bold|traditional|understated|creative|formal|contemporary|subtle|new|and|,)'
  const styled = new RegExp(
    `^(?:(?:give|show) (?:me|it|my (?:résumé|resume|cv)) |(?:choose|pick|design|create|try) )(?:a |an |the )?(?:${styleWord}[, ]+){1,6}(?:layout|look|design|style|feel)(?: for (?:me|my (?:résumé|resume|cv)))?[.!? ]*$`,
    'iu',
  )
  const makeLook = new RegExp(
    `^(?:make|clean up) (?:it|this|the page|my (?:résumé|resume|cv))(?: look| feel)? (?:${styleWord}[, ]*){1,6}[.!? ]*$`,
    'iu',
  )
  if (styled.test(q) || (/\b(?:look|feel)\b/i.test(q) && makeLook.test(q)) || /^clean up (?:the |my )?(?:layout|look|design|formatting|page|résumé|resume)[.!? ]*$/iu.test(q))
    return true
  return q === designRequest ||
    /^(?:kimi[, ]+)?(?:please )?(?:(?:redesign|restyle|reformat) (?:my |this |the )?(?:résumé|resume|cv|layout|page)|(?:you )?(?:choose|pick|decide|design|create) (?:the |a |my )?(?:best |new |custom )?(?:layout|design|formatting|look)(?: for (?:me|my (?:résumé|resume|cv)))?|(?:make|give) (?:my (?:résumé|resume|cv)|it) (?:look (?:cleaner|better|more professional)|a new look))(?:[,.; ]+(?:keep (?:every word|(?:all |the |my )?(?:wording|text|content)(?: unchanged)?)|(?:without|no) images|text only))?[.!? ]*$/iu.test(q)
}
