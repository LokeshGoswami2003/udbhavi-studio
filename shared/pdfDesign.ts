import { z } from 'zod'
import { maxDocumentPages, schema, sectionKeys, type Resume, type SectionKey } from './resume.ts'

// Only closed-choice layout options and positions of visible text belong
// here. Do not serialize names, links, text, or hidden fields.
const fields = schema.shape
const settings = z.object({
  template: fields.template,
  structure: fields.structure,
  compact: fields.compact,
  paperSize: fields.paperSize,
  accent: fields.accent,
  typeface: fields.typeface,
  bodySize: fields.bodySize,
  margins: fields.margins,
  headings: fields.headings,
  alignment: fields.alignment,
  icons: fields.icons,
  emphasis: fields.emphasis,
  linkStyle: fields.linkStyle,
  linkColor: fields.linkColor,
  lineSpacing: fields.lineSpacing,
  sectionGap: fields.sectionGap,
  lead: fields.lead,
  order: fields.order,
  pageBreaks: fields.pageBreaks,
})
const metadata = z
  .object({
    version: z.literal(1),
    settings: settings.strict(),
    // Layout hints for entry headers that span several physical PDF lines.
    flow: z
      .array(
        z.tuple([
          z.int().min(1).max(maxDocumentPages),
          z.int().min(0).max(842),
          z.enum(['wrap', 'subtitle', 'references']),
        ]),
      )
      .max(160)
      .optional(),
    positions: z
      .array(z.tuple([z.enum(sectionKeys), z.int().min(1).max(maxDocumentPages), z.int().min(0).max(842)]))
      .max(sectionKeys.length + maxDocumentPages - 1),
  })
  .strict()
export type PdfDesign = z.infer<typeof metadata>
export type HeadingPosition = [SectionKey, number, number]
export type FlowMark = NonNullable<PdfDesign['flow']>[number]

export function encodeDesign(r: Resume, positions: HeadingPosition[], flow: FlowMark[] = []) {
  return JSON.stringify({
    version: 1,
    settings: settings.parse(r),
    positions,
    flow: flow.length ? flow.slice(0, 160) : undefined,
  })
}

// Treat document properties as untrusted. Missing or altered metadata must
// never prevent ordinary text extraction.
export function decodeDesign(info: unknown): PdfDesign | undefined {
  const props = info as { Creator?: unknown; Custom?: unknown } | null
  if (props?.Creator !== 'Udbhavi Studio' || !(props.Custom instanceof Map)) return
  const raw: unknown = props.Custom.get('StudioDesign')
  if (typeof raw !== 'string' || raw.length > 6144) return
  try {
    return metadata.parse(JSON.parse(raw))
  } catch {
    return
  }
}
