import { encodeDesign, type HeadingPosition, type FlowMark } from '../shared/pdfDesign.ts'
import { skillGroups, highlights, breakSpans, type Span } from './typography.ts'
import { contentStats, writingAdvice } from './quality.ts'
import { contentQuestion, longestBullet } from '../shared/guide.ts'
import PDFDocument from 'pdfkit'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { contactItems, normalizeGithubUrl, linkCaption, linkKey } from '../shared/contact.ts'
import {
  entryKeys,
  maxDocumentPages,
  certificateLines,
  sectionOrder,
  sectionName,
  type SectionKey,
  type Layout,
  type Entry,
  type Resume,
} from '../shared/resume.ts'
import { designs, accents } from '../shared/templates.ts'
import { pagePlans } from './pagination.ts'

type PrimaryFont =
  'body' | 'bold' | 'book' | 'serif' | 'human' | 'humanBold' | 'italic' | 'bookItalic' | 'humanItalic'
type FontKey =
  | PrimaryFont
  | 'italicExt'
  | 'humanItalicExt'
  | 'bookItalicExt'
  | 'bodyExt'
  | 'boldExt'
  | 'bookExt'
  | 'serifExt'
  | 'humanExt'
  | 'humanBoldExt'
  | 'jp'
  | 'jpBold'
type Run = { font: FontKey; text: string }
type GlyphFont = {
  hasGlyphForCodePoint(codePoint: number): boolean
  ascent: number
  capHeight: number
  unitsPerEm: number
}

const resolve = createRequire(import.meta.url).resolve
const fonts: Record<PrimaryFont, string> = {
  body: resolve('@fontsource/inter/files/inter-latin-400-normal.woff'),
  human: resolve('@fontsource/source-sans-3/files/source-sans-3-latin-400-normal.woff'),
  humanBold: resolve('@fontsource/source-sans-3/files/source-sans-3-latin-700-normal.woff'),
  humanItalic: resolve('@fontsource/source-sans-3/files/source-sans-3-latin-400-italic.woff'),
  italic: resolve('@fontsource/inter/files/inter-latin-400-italic.woff'),
  bookItalic: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-400-italic.woff'),
  bold: resolve('@fontsource/inter/files/inter-latin-700-normal.woff'),
  serif: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-700-normal.woff'),
  book: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-400-normal.woff'),
}
const fontPaths: Record<FontKey, string> = {
  ...fonts,
  bookItalicExt: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-ext-400-italic.woff'),
  humanItalicExt: resolve('@fontsource/source-sans-3/files/source-sans-3-latin-ext-400-italic.woff'),
  italicExt: resolve('@fontsource/inter/files/inter-latin-ext-400-italic.woff'),
  humanExt: resolve('@fontsource/source-sans-3/files/source-sans-3-latin-ext-400-normal.woff'),
  humanBoldExt: resolve('@fontsource/source-sans-3/files/source-sans-3-latin-ext-700-normal.woff'),
  bodyExt: resolve('@fontsource/inter/files/inter-latin-ext-400-normal.woff'),
  boldExt: resolve('@fontsource/inter/files/inter-latin-ext-700-normal.woff'),
  bookExt: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-ext-400-normal.woff'),
  serifExt: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-ext-700-normal.woff'),
  jp: fileURLToPath(new URL('./fonts/BIZUDPGothic-Regular.ttf', import.meta.url)),
  jpBold: fileURLToPath(new URL('./fonts/BIZUDPGothic-Bold.ttf', import.meta.url)),
}
const fallbacks: Record<PrimaryFont, FontKey[]> = {
  body: ['body', 'bodyExt', 'jp'],
  human: ['human', 'humanExt', 'bodyExt', 'jp'],
  humanBold: ['humanBold', 'humanBoldExt', 'boldExt', 'jpBold'],
  italic: ['italic', 'italicExt', 'bodyExt', 'jp'],
  bookItalic: ['bookItalic', 'bookItalicExt', 'bookExt', 'jp'],
  humanItalic: ['humanItalic', 'humanItalicExt', 'humanExt', 'bodyExt', 'jp'],
  bold: ['bold', 'boldExt', 'jpBold'],
  book: ['book', 'bookExt', 'jp'],
  serif: ['serif', 'serifExt', 'jpBold'],
}
const cjkBreakRe = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u
const ignoredGlyphRe =
  /[\s\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202f\ufeff\ufe0e\ufe0f]/u
const bulletPrefixRe = /^[•●▪◦\-–]\s+/

let probeDoc: PDFKit.PDFDocument | undefined
const glyphFonts = new Map<FontKey, GlyphFont>()

function glyphFont(key: FontKey): GlyphFont {
  const cached = glyphFonts.get(key)
  if (cached) return cached
  probeDoc ??= new PDFDocument({ autoFirstPage: false })
  probeDoc.registerFont(key, fontPaths[key])
  probeDoc.font(key)
  const internal = (probeDoc as unknown as { _font: { font: GlyphFont } })._font.font
  glyphFonts.set(key, internal)
  return internal
}

function pickFont(base: PrimaryFont, ch: string): FontKey {
  const cp = ch.codePointAt(0)!
  // Keep ASCII space and control characters on the primary font to preserve spacing.
  if (cp <= 0x7e) return base
  for (const key of fallbacks[base]) {
    if (glyphFont(key).hasGlyphForCodePoint(cp)) return key
  }
  return base
}

function splitRuns(text: string, base: PrimaryFont): Run[] {
  const runs: Run[] = []
  for (const ch of text) {
    const font = pickFont(base, ch)
    const prev = runs.at(-1)
    if (prev && prev.font === font) prev.text += ch
    else runs.push({ font, text: ch })
  }
  return runs
}

function needsFallback(text: string, base: PrimaryFont) {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    if (cp > 0x7e && pickFont(base, ch) !== base) return true
  }
  return false
}

function baselineShift(base: PrimaryFont, run: FontKey, pt: number) {
  if (base === run) return 0
  const b = glyphFont(base)
  const f = glyphFont(run)
  return (b.ascent / b.unitsPerEm - f.ascent / f.unitsPerEm) * pt
}

function ascent(font: PrimaryFont, pt: number) {
  const f = glyphFont(font)
  return (f.ascent * pt) / f.unitsPerEm
}

function capHeight(font: PrimaryFont, pt: number) {
  const f = glyphFont(font)
  return (f.capHeight * pt) / f.unitsPerEm
}

function tokenizeLine(line: string): string[] {
  const tokens: string[] = []
  let buffer = ''
  const flush = () => {
    if (buffer) {
      tokens.push(buffer)
      buffer = ''
    }
  }
  for (const ch of line) {
    if (/\s/.test(ch) || cjkBreakRe.test(ch)) {
      flush()
      tokens.push(ch)
    } else {
      buffer += ch
    }
  }
  flush()
  return tokens
}

function missingGlyphWarnings(r: Resume, body: PrimaryFont, strong: PrimaryFont, nameFace: PrimaryFont) {
  const missing = new Map<string, string[]>()
  const seen = new Map<string, Set<string>>()
  function scan(label: string, text: string, base: PrimaryFont) {
    if (!text) return
    const chain = fallbacks[base]
    for (const ch of text) {
      if (ignoredGlyphRe.test(ch)) continue
      const cp = ch.codePointAt(0)!
      if (cp <= 0x7e || chain.some((key) => glyphFont(key).hasGlyphForCodePoint(cp))) continue
      let list = missing.get(label)
      let set = seen.get(label)
      if (!list || !set) {
        list = []
        set = new Set()
        missing.set(label, list)
        seen.set(label, set)
      }
      if (!set.has(ch)) {
        set.add(ch)
        list.push(ch)
      }
    }
  }
  scan('Name', r.name, nameFace)
  scan('Professional title', r.role, body)
  for (const value of contactItems(r.contact)) scan('Contact details', value, body)
  for (const section of sectionOrder(r)) {
    const value = r[section]
    if (
      !value ||
      (typeof value === 'string' && !value.trim()) ||
      (Array.isArray(value) && !value.length)
    )
      continue
    if (r.titles?.[section]) scan('Section headings', r.titles[section], 'bold')
  }
  scan(sectionName(r, 'summary'), r.summary, body)
  scan(sectionName(r, 'skills'), r.skills, body)
  scan(sectionName(r, 'credentials'), r.credentials ?? '', body)
  for (const section of entryKeys(r)) {
    const label = sectionName(r, section)
    for (const e of r[section] ?? []) {
      scan(label, e.title, strong)
      scan(label, e.subtitle, body)
      scan(label, e.dates, body)
      if (e.link) scan(label, e.link.replace(/^https?:\/\//i, ''), body)
      for (const link of e.extraLinks ?? []) scan(label, link.replace(/^https?:\/\//i, ''), body)
      for (const raw of e.details.split('\n')) {
        scan(label, raw.trim().replace(bulletPrefixRe, ''), body)
      }
    }
  }
  const warnings: string[] = []
  for (const [label, chars] of missing) {
    const shown = chars.slice(0, 6).join(', ')
    const extra = chars.length > 6 ? ` (+${chars.length - 6} more)` : ''
    warnings.push(
      `Missing PDF font glyphs in ${label}: ${shown}${extra}. Replace or remove them before sharing.`,
    )
  }
  return warnings
}

export async function renderPDF(r: Resume) {
  return (await compose(r)).pdf
}

type Row = { height: number; draw: (y: number) => void; bullet?: boolean }
type Group = { id?: string; continuation?: Row; rows: Row[]; gap: number; keep: number }
type Density = { margin: number; size: number; spacing: number; inline: boolean }

const sum = (rows: Row[]) => rows.reduce((n, row) => n + row.height, 0)

// Draw paths instead of font characters so copy/paste and ATS text stay clean.
function drawContactIcon(pdf: PDFKit.PDFDocument, value: string, x: number, y: number, color: string, side: number) {
  pdf
    .save()
    .translate(x, y)
    .scale(side / 24)
    .lineWidth(2.05)
    .lineJoin('round')
    .lineCap('round')
    .strokeColor(color)
  if (value.includes('@')) pdf.roundedRect(1, 4, 22, 16, 2).stroke().path('M2 6 L12 13 L22 6').stroke()
  else if (/^\+?[\d (][\d ().-]{6,}$/.test(value))
    pdf.path('M3 3 L8 2 L10 8 L7 10 Q9 15 14 17 L16 14 L22 16 L21 21 Q15 24 7 16 Q0 9 3 3 Z').stroke()
  else if (/linkedin/i.test(value))
    pdf.circle(5, 5, 1.4).stroke().path('M5 10 V21 M10 10 V21 M10 14 C11 8 20 8 20 14 V21').stroke()
  else if (/leetcode/i.test(value))
    pdf.path('M15 2 L5 12 Q2 15 5 18 L8 21 Q12 24 16 20 M9 8 Q13 4 18 9 M10 15 H22').stroke()
  else if (/github|gitlab/i.test(value))
    pdf.path('M7 6 L1 12 L7 18 M17 6 L23 12 L17 18 M15 3 L9 21').stroke()
  else if (contactURL(value) || /website|portfolio/i.test(value))
    pdf.circle(12, 12, 10).stroke().ellipse(12, 12, 4, 10).stroke().path('M2 12 H22').stroke()
  else pdf.path('M12 22 Q4 14 4 9 A8 8 0 1 1 20 9 Q20 14 12 22 Z').stroke().circle(12, 9, 2.6).stroke()
  pdf.restore()
}

function contactURL(text: string) {
  if (/^\+?[\d (][\d ().-]{6,}$/.test(text)) return 'tel:' + text.replace(/[^\d+]/g, '')
  if (/^[^\s@]+@[^\s@]+\.[^\s]+$/.test(text)) return 'mailto:' + text
  if (!/^(?:https?:\/\/|www\.)/i.test(text) && /^(?:asp\.net|[\w.-]+\.(?:js|ts|jsx|tsx|py|mod|java|cs|rb|go|rs))$/i.test(text)) return
  if (/^(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}(?::\d{1,5})?(?:\/\S*)?$/i.test(text))
    return /^https?:/i.test(text) ? text : 'https://' + text
}

// Measure with the actual embedded fonts and PDFKit's own wrapping rules. Each
// pass builds drawing instructions. Only the chosen layout is written to the PDF.
export const pageLimit = new Error('This draft exceeds the ' + maxDocumentPages + '-page limit. Shorten it to export.')
export function compose(r: Resume, maxPages = Infinity, visualReview = false): Promise<{ pdf: Buffer; layout: Layout }> {
  return new Promise((done, fail) => {
    const preset = r.structure ? undefined : r.template
    const d = r.structure
      ? {
          font: 'Sans', gap: 1, margin: 42, style: 'rule',
          head: { Open: 'left', Ruled: 'line', Panel: 'panel', Bar: 'bar' }[r.structure.header],
        }
      : designs[r.template]
    const style =
      r.headings && r.headings !== 'Template' ? r.headings.toLowerCase() : d.style
    const pdf = new PDFDocument({
      size: r.paperSize === 'Letter' ? 'LETTER' : 'A4',
      margin: 0,
      bufferPages: true,
      info: { Title: r.name + ' – Resume', Creator: 'Udbhavi Studio' },
    })
    const chunks: Buffer[] = []
    const layout: Layout = { pages: 1, fill: [], splits: 0, warnings: [] }
    pdf
      .on('data', (data) => chunks.push(data))
      .on('end', () => done({ pdf: Buffer.concat(chunks), layout }))
      .on('error', fail)
    const registered = new Set<FontKey>()
    for (const [key, path] of Object.entries(fonts) as [PrimaryFont, string][]) {
      pdf.registerFont(key, path)
      registered.add(key)
    }
    function ensureFont(key: FontKey) {
      if (!registered.has(key)) {
        pdf.registerFont(key, fontPaths[key])
        registered.add(key)
      }
    }
    const accent = accents[r.accent ?? 'Ink']
    const ink = '#181818',
      muted = '#454545'
    const linkInk = r.linkColor && r.linkColor !== 'Match' ? accents[r.linkColor] : accent
    const family = r.typeface ?? d.font
    const book = family === 'Serif',
      human = family === 'Humanist'
    const blueprint = preset === 'Blueprint',
      classic = preset === 'Classic'
    const highlight = highlights(r)
    const slanted: PrimaryFont = book ? 'bookItalic' : human ? 'humanItalic' : 'italic'
    const body: PrimaryFont = book ? 'book' : human ? 'human' : 'body',
      strong: PrimaryFont = book ? 'serif' : human ? 'humanBold' : 'bold'
    const center = r.alignment === 'Center' || (r.alignment !== 'Left' && d.head === 'center')
    const order = sectionOrder(r)
    const positions: HeadingPosition[] = []
    const flow: FlowMark[] = []
    function markFlow(kind: FlowMark[2],y:number,font:PrimaryFont,pt:number) {
      flow.push([layout.pages, Math.round(pdf.page.height - y - ascent(font,pt)),kind])
    }
    // PDF text coordinates use a bottom-left origin and a baseline. Record
    // the position during drawing so pagination and line wrapping are final.
    function markSection(section: SectionKey, y: number, font: PrimaryFont, pt: number) {
      const f = glyphFont(font)
      positions.push([
        section,
        layout.pages,
        Math.round(pdf.page.height - y - (pt * f.ascent) / f.unitsPerEm),
      ])
    }
    const nameFace: PrimaryFont = r.typeface
      ? strong
      : preset === 'Editorial' || book
        ? 'serif'
        : strong

    function face(font: FontKey, pt: number, color = ink) {
      ensureFont(font)
      return pdf.font(font).fontSize(pt).fillColor(color)
    }
    function measureRunWidth(text: string, font: FontKey, pt: number, characterSpacing = 0) {
      ensureFont(font)
      return pdf
        .font(font)
        .fontSize(pt)
        .widthOfString(text, characterSpacing ? { characterSpacing } : undefined)
    }
    function measureTextWidth(text: string, base: PrimaryFont, pt: number, characterSpacing = 0) {
      if (!needsFallback(text, base)) return measureRunWidth(text, base, pt, characterSpacing)
      let total = 0
      for (const run of splitRuns(text, base)) {
        total += measureRunWidth(run.text, run.font, pt, characterSpacing)
      }
      return total
    }
    function drawLine(
      text: string,
      base: PrimaryFont,
      pt: number,
      x: number,
      y: number,
      color = ink,
      options: PDFKit.Mixins.TextOptions = {},
    ) {
      if (!needsFallback(text, base)) {
        face(base, pt, color).text(text, x, y, options)
        return
      }
      const { characterSpacing = 0, link, underline } = options
      let cx = x
      for (const run of splitRuns(text, base)) {
        const dy = baselineShift(base, run.font, pt)
        const rw = measureRunWidth(run.text, run.font, pt, characterSpacing)
        face(run.font, pt, color).text(run.text, cx, y + dy, {
          lineBreak: false,
          ...(characterSpacing ? { characterSpacing } : {}),
          ...(link ? { link } : {}),
          ...(underline ? { underline } : {}),
        })
        cx += rw
      }
    }
    function wrapLines(
      text: string,
      base: PrimaryFont,
      pt: number,
      maxWidth: number,
      characterSpacing = 0,
      lineBreak = true,
    ) {
      const hard = text.split('\n')
      if (!lineBreak) return hard
      const lines: string[] = []
      for (const paragraphText of hard) {
        if (!paragraphText) {
          lines.push('')
          continue
        }
        const tokens = tokenizeLine(paragraphText)
        let current = ''
        let currentW = 0
        for (const token of tokens) {
          const isSpace = /^\s+$/.test(token)
          if (!current && isSpace) continue
          const tokenW = measureTextWidth(token, base, pt, characterSpacing)
          if (current && currentW + tokenW > maxWidth && !isSpace) {
            lines.push(current.trimEnd())
            current = ''
            currentW = 0
          }
          if (!current && tokenW > maxWidth) {
            for (const ch of token) {
              const chW = measureTextWidth(ch, base, pt, characterSpacing)
              if (current && currentW + chW > maxWidth) {
                lines.push(current)
                current = ch
                currentW = chW
              } else {
                current += ch
                currentW += chW
              }
            }
          } else {
            current += token
            currentW += tokenW
          }
        }
        if (current) lines.push(current.trimEnd())
        else if (!lines.length || paragraphText.trim() === '') lines.push('')
      }
      return lines
    }
    const widthCache = new Map<string, number>()
    function measure({ margin: edge, size, spacing: k, inline }: Density) {
      // A label rail keeps design case studies together without splitting the
      // reading order into two independent columns.
      const sideLabels = r.structure
        ? r.structure.sections === 'Side labels'
        : preset === 'Studio' && (!r.headings || r.headings === 'Template')
      const rail = sideLabels ? (inline ? 88 : 94) : 0
      const m = edge + rail
      const w = pdf.page.width - 2 * edge - rail
      const height = pdf.page.height - 2 * edge - 2
      const groups: Group[] = []
      const nativeHeight = pdf.font(body).fontSize(size).currentLineHeight(true)
      const linePt = size * (r.lineSpacing && r.lineSpacing !== 'Auto'
        ? Number(r.lineSpacing)
        : 1.11 + Math.min(k, 1.38) * 0.18)
      const lineGap = linePt - nativeHeight
      const titlePt = size + (inline ? 0.75 : human ? 1.15 : 0.85)
      function width(text: string, font: PrimaryFont = body, pt = size) {
        const key = font + '@' + pt + ' ' + text
        let value = widthCache.get(key)
        if (value === undefined) {
          value = measureTextWidth(text, font, pt)
          widthCache.set(key, value)
        }
        return value
      }
      function paragraph(
        text: string,
        font: PrimaryFont = body,
        pt = size,
        color = ink,
        offset = 0,
        options: PDFKit.Mixins.TextOptions = {},
      ): Row {
        // Bound PDFKit's repeated shaping of long unbroken words from
        // imported files. Keep every character and the original URL target.
        text = text.replace(/\S{160,}/gu, (token) => {
          const chars = Array.from(token)
          const pieces: string[] = []
          for (let at = 0; at < chars.length;) {
            let end = Math.min(chars.length, at + 55)
            if (options.link && end < chars.length) {
              // Prefer a path or query boundary without modifying the target.
              for (let i = end; i > at + 28; i--) {
                if (/[/?&#-]/.test(chars[i - 1])) {
                  end = i
                  break
                }
              }
            }
            pieces.push(chars.slice(at, end).join(''))
            at = end
          }
          return pieces.join('\n')
        })
        const opts = {
          width: w - offset,
          lineGap: font === body && pt === size ? lineGap : Math.max(-0.55, lineGap),
          ...options,
        }
        if (!needsFallback(text, font)) {
          const h = pdf.font(font).fontSize(pt).heightOfString(text, opts)
          return {
            height: h,
            draw(y) {
              face(font, pt, color).text(text, m + offset, y, opts)
            },
          }
        }
        const rawLineH = pdf.font(font).fontSize(pt).currentLineHeight(true)
        const step = rawLineH + opts.lineGap
        const lines = wrapLines(
          text,
          font,
          pt,
          opts.width,
          opts.characterSpacing ?? 0,
          opts.lineBreak !== false,
        )
        return {
          height: lines.length * step,
          draw(y) {
            const startPages = layout.pages
            let curY = y
            for (const line of lines) {
              if (curY > edge && curY + rawLineH > pdf.page.height - edge) {
                pdf.addPage()
                curY = edge
              }
              const lw = measureTextWidth(line, font, pt, opts.characterSpacing ?? 0)
              const extra = Math.max(0, opts.width - lw)
              const x =
                m + offset + (opts.align === 'right' ? extra : opts.align === 'center' ? extra / 2 : 0)
              if (line)
                drawLine(line, font, pt, x, curY, color, { ...opts, lineBreak: false, align: 'left' })
              curY += step
            }
            if (layout.pages !== startPages) pdf.y = curY
          },
        }
      }
      // Use exactly the same independently measured lines for both placement
      // and drawing. PDFKit handles long unbroken strings and paragraphs that
      // may need to flow across real pages.
      function rich(spans: Span[], offset = 0, reserve = 0, rebalance = true): Row {
        const text = spans.map((x) => x.text).join('')
        const available = w - offset - reserve
        const lines =
          text.length <= 900 && !text.includes('\n') && !cjkBreakRe.test(text)
            ? breakSpans(
                spans,
                available - 1,
                (word, bold) => width(word, bold ? strong : body),
                rebalance,
              )
            : undefined
        if (
          !lines?.length ||
          lines.length * linePt > height * 0.38 ||
          lines.some(
            (line) => line.reduce((n, s) => n + width(s.text, s.bold ? strong : body), 0) > available,
          )
        )
          return paragraph(text, body, size, ink, offset, { width: available })
        return {
          height: lines.length * linePt,
          draw(y) {
            for (const line of lines) {
              let x = m + offset
              for (const s of line) {
                const font = s.bold ? strong : body
                drawLine(s.text, font, size, x, y + baselineShift(body, font, size), ink, {
                  lineBreak: false,
                })
                x += width(s.text, font)
              }
              y += linePt
            }
          },
        }
      }
      const indent = inline ? 10.5 : 12.5
      function marked(p: Row, gap = 2 * k, show = true): Row {
        return {
          height: p.height + gap,
          bullet: true,
          draw(y) {
            if (show) {
              // A real text marker survives copy/paste and separates adjacent
              // bullets from their wrapped lines during PDF import.
              const pt = size * 0.8
              const top =
                y +
                gap +
                (glyphFont(body).ascent * size) / glyphFont(body).unitsPerEm -
                (glyphFont('body').ascent * pt) / glyphFont('body').unitsPerEm
              drawLine('•', 'body', pt, m + 1.2, top, muted, { lineBreak: false })
            }
            p.draw(y + gap)
          },
        }
      }
      function rule(y: number, start = m, color = accent, weight = 0.7) {
        pdf
          .moveTo(start, y)
          .lineTo(m + w, y)
          .strokeColor(color)
          .lineWidth(weight)
          .stroke()
      }

      let count = 0,
        railHeight = 0
      function heading(section: SectionKey): Row {
        const number = ++count
        const name = sectionName(r, section)
        if (rail) {
          const words = wrapLines(name.toUpperCase(), 'bold', 9.1, rail - (inline ? 8 : 12), 0.25)
          railHeight = 13 + words.length * 11
          return {
            height: 0,
            draw(y) {
              markSection(section, y, 'body', 8.3)
              rule(y - 4, edge, '#999999', 0.45)
              drawLine(String(number).padStart(2, '0'), 'body', 8.3, edge, y, muted, {
                lineBreak: false,
              })
              for (const [i, label] of words.entries())
                drawLine(label, 'bold', 9.1, edge, y + 12 + i * 11, accent, {
                  characterSpacing: 0.25,
                  lineBreak: false,
                })
            },
          }
        }
        const titleCase = style === 'plain' || (style === 'stripe' && preset === 'Portfolio')
        const caps = (blueprint || classic) && style === 'underline'
        const label = titleCase ? name : name.toUpperCase()
        const font: PrimaryFont = caps ? 'book' : style === 'plain' || book ? 'serif' : strong
        const opts = {
          characterSpacing: titleCase ? 0 : caps ? 0.67 : book ? 0.72 : 0.85,
          lineBreak: false,
        }
        let pt = titleCase
          ? size + 2.6
          : caps
            ? size + 0.65
            : book
              ? size + 0.5
              : human
                ? size + 0.5
                : Math.max(9.8, size - 0.15)
        while (pt > 6 && measureTextWidth(label, font, pt, opts.characterSpacing) > w - 30) pt -= 0.25
        const deep = ['underline', 'double', 'band'].includes(style)
        const base = ascent(font, pt)
        const cap = capHeight(font, pt)
        const lineY = base + (deep ? 3.5 : 1.6)
        const spaceAfter = inline ? 2.7 : 3.8
        return {
          height: lineY + spaceAfter + (deep ? 0.65 : 0) + (style === 'band' ? 2 : 0),
          draw(y) {
            let x = m,
              dy = 0
            switch (style) {
              case 'rule':
                rule(
                  y + base - cap / 2,
                  m + measureTextWidth(label, font, pt, opts.characterSpacing) + 10,
                  '#acacac',
                  0.5,
                )
                break
              case 'underline':
                pdf.save().strokeOpacity(caps ? 0.69 : 0.56)
                rule(y + lineY, m, accent, caps ? 0.48 : 0.62)
                pdf.restore()
                break
              case 'flag':
                pdf.rect(m, y + base - cap - 0.95, 2.5, cap + 1.9).fill(accent)
                x += 8
                break
              case 'number':
                drawLine(String(number).padStart(2, '0'), 'body', 8.6, m, y + 1.3, muted, opts)
                x += 22
                break
              case 'stripe':
                pdf.rect(m, y + base - cap / 2 - 0.8, 14, 1.6).fill(accent)
                x += 21
                break
              case 'double':
                pdf.save().strokeOpacity(0.72)
                rule(y + lineY - 1.2, m, accent, 0.55)
                rule(y + lineY + 1, m, accent, 0.38)
                pdf.restore()
                break
              case 'band':
                pdf
                  .save()
                  .fillOpacity(0.085)
                  .rect(m, y, w, lineY + 2)
                  .fill(accent)
                  .restore()
                x += 6
                dy = 1
                break
            }
            markSection(section, y + dy, font, pt)
            drawLine(label, font, pt, x, y + dy, accent, opts)
          },
        }
      }

      // The masthead spans the whole page even in designs with a section rail.
      function masthead() {
        const m = edge,
          w = pdf.page.width - 2 * edge
        const contactPt = human ? (inline ? 9.65 : 10.25) : inline ? 9.1 : 9.6
        const contacts = contactItems(r.contact)
        const icons = r.icons !== 'Hide'
        const side = contactPt * 0.84
        const iconSpace = icons ? side + 3.25 : 0
        const info: Row[] = []
        const divider = inline ? 12 : 15
        const contactFont: PrimaryFont = book ? 'book' : body
        type Contact = { label: string; target?: string; width: number; value: string }
        const items: Contact[] = []
        for (const value of contacts) {
          const target = contactURL(value)
          const label =
            target?.startsWith('http')
              ? r.linkStyle !== 'URLs' ? linkCaption(target, true) : value.replace(/^https?:\/\/(?:www\.)?/i, '')
              : value
          if (
            !target &&
            contacts.some(
              (other) =>
                other !== value &&
                contactURL(other)?.startsWith('http') &&
                linkCaption(contactURL(other)!, true).toLowerCase() === label.toLowerCase(),
            )
          )
            continue
          items.push({ value, label, target, width: width(label, contactFont, contactPt) + iconSpace })
        }
        function contactRow(row: Contact[]) {
          if (!row.length) return
          const used = row.reduce((s, c) => s + c.width, 0) + divider * (row.length - 1)
          if (used > w && row.length === 1) {
            info.push(
              paragraph(row[0].label, contactFont, contactPt, row[0].target ? linkInk : muted, -rail, {
                link: row[0].target,
                align: center ? 'center' : 'left',
              }),
            )
            return
          }
          info.push({
            height: contactPt * (human ? 1.42 : 1.4),
            draw(y) {
              let x = center ? m + (w - used) / 2 : m
              const middle = y + ascent(contactFont, contactPt) - capHeight(contactFont, contactPt) / 2
              for (const [i, c] of row.entries()) {
                if (i) {
                  if (!icons) pdf.circle(x + divider / 2, middle, 0.85).fill(muted)
                  x += divider
                }
                const tone = c.target && linkInk !== accents.Ink ? linkInk : muted
                if (icons) drawContactIcon(pdf, c.value, x, middle - side / 2, tone, side)
                drawLine(c.label, contactFont, contactPt, x + iconSpace, y, tone, {
                  lineBreak: false,
                  link: c.target,
                })
                x += c.width
              }
            },
          })
        }
        // Minimize raggedness across all contact rows instead of stranding one
        // profile on its own line whenever a second line is necessary.
        const cost: number[] = []
        const end: number[] = []
        cost[items.length] = 0
        for (let i = items.length - 1; i >= 0; i--) {
          let used = 0
          cost[i] = Infinity
          for (let j = i; j < items.length; j++) {
            used += items[j].width + (j > i ? divider : 0)
            if (used > w && j > i) break
            const penalty = cost[j + 1] + w * w + (w - Math.min(w, used)) ** 2
            if (penalty < cost[i]) {
              cost[i] = penalty
              end[i] = j + 1
            }
          }
        }
        for (let i = 0; i < items.length; i = end[i]) contactRow(items.slice(i, end[i]))
        const name = r.name.trim() || 'Your name'
        const maxPt =
          blueprint
            ? inline
              ? 20.5
              : 22.5
            : preset === 'Campus'
              ? 23
              : inline
                ? 22
                : d.head === 'panel'
                  ? 28
                  : book
                    ? 27
                    : 25.5
        const offset = !center && d.head === 'inset' && preset !== 'Launch' ? 16 : 0
        const pt = Math.max(
          17,
          Math.min(maxPt, ((w - offset - 1) * maxPt) / Math.max(width(name, nameFace, maxPt), 1)),
        )
        const align = center ? 'center' : 'left'
        const header: Row[] = [
          paragraph(
            name,
            nameFace,
            pt,
            ['panel', 'bar'].includes(d.head) ? accent : ink,
            offset - rail,
            {
              align,
            },
          ),
        ]
        if (r.role && human) header[0].height -= 1.4
        if (r.role)
          header.push(
            paragraph(
              r.role,
              book ? 'bookItalic' : body,
              inline ? 10.8 : center ? 11.6 : 12,
              muted,
              offset - rail,
              { align },
            ),
          )
        const bar = d.head === 'bar',
          panel = d.head === 'panel' && preset !== 'Care',
          bottom = d.head === 'line' || preset === 'Care' || preset === 'Launch'
        const headerHeight = sum(header)
        const headGap = info.length ? (r.role ? 4.7 : 2.7) * k : 0
        const headerTotal =
          headerHeight + headGap + sum(info) + (bar ? 10 : 0) + (panel ? 8 : bottom ? 6 : 0)
        groups.push({
          gap: 0,
          keep: 0,
          rows: [
            {
              height: headerTotal,
              draw(y) {
                if (bar) {
                  pdf.rect(center ? m + (w - 43) / 2 : m, y, 43, 3).fill(accent)
                  y += 10
                }
                if (panel) {
                  pdf
                    .save()
                    .fillOpacity(0.08)
                    .rect(0, 0, pdf.page.width, m + headerTotal)
                    .fill(accent)
                    .restore()
                  pdf.rect(0, 0, pdf.page.width, 4).fill(accent)
                }
                if (offset) pdf.rect(m, y + 3, 4, headerHeight - 5).fill(accent)
                for (const row of header) {
                  if (visualReview && row === header[0]) {
                    const span = Math.min(w, width(name, nameFace, pt))
                    pdf.rect(center ? m + (w - span) / 2 : m + offset, y + 2, span, row.height * 0.7).fill('#adb5bf')
                  } else row.draw(y)
                  y += row.height
                }
                y += headGap
                for (const row of info) {
                  if (visualReview) pdf.rect(m, y + 2, w, row.height * 0.6).fill('#d2d6dc')
                  else row.draw(y)
                  y += row.height
                }
                if (bottom) rule(y + 5, m, accent, preset === 'Care' ? 1.25 : 0.8)
              },
            },
          ],
        })
      }
      masthead()

      const refPt = human ? Math.max(9.5, size - 0.7) : Math.max(9.05, size - 0.85)
      function referenceRow(targets: string[], custom?: string) {
        const labels = targets.map((url) => custom ?? linkCaption(url))
        const refs = targets.map((url, i) => {
          const occurrence = labels.slice(0, i).filter((l) => l === labels[i]).length
          const label = labels[i] + (occurrence ? ' ' + (occurrence + 1) : '')
          return { url, label, width: width(label, body, refPt) }
        })
        const gap = Math.max(13.5, refPt * 1.2)
        const rows: (typeof refs)[] = [[]]
        let total = 0
        for (const ref of refs) {
          if (total && total + gap + ref.width > w) {
            rows.push([])
            total = 0
          }
          rows.at(-1)!.push(ref)
          total += (total ? gap : 0) + ref.width
        }
        return {
          width: rows.length === 1 ? total : Infinity,
          fits: refs.every((ref) => ref.width <= w),
          height: rows.length * linePt,
          draw(y: number, x0 = m + w - total, standalone = false) {
            for (const row of rows) {
              if (standalone) markFlow('references',y,body,refPt)
              let x = x0
              const base = y + ascent(body, refPt)
              for (const [i, ref] of row.entries()) {
                if (i) {
                  pdf.circle(x + gap / 2, base - capHeight(body, refPt) / 2, 0.73).fill('#909090')
                  x += gap
                }
                if (visualReview) pdf.rect(x, y + 2, ref.width, refPt * 0.8).fill('#d2d6dc')
                else drawLine(ref.label, body, refPt, x, y, linkInk, {
                  link: ref.url,
                  lineBreak: false,
                })
                // Hairlines under plain black links signal that they are live.
                if (linkInk === accents.Ink)
                  pdf.moveTo(x, base + 1.7).lineTo(x + ref.width, base + 1.7)
                    .lineWidth(0.42).strokeColor('#828282').stroke()
                x += ref.width
              }
              y += linePt
            }
          },
        }
      }
      const referenceGap = Math.max(14, titlePt * 1.2)
      // A light, shared column for institutions makes a short education
      // history scannable. Only use it when every row can fit naturally.
      const datePt = Math.max(9.35, size - (human ? 0.4 : 0.6))
      const subPt = Math.max(9.5, size - (human ? 0.2 : 0.35))
      const dateFont: PrimaryFont = book ? 'book' : body
      const educationX = Math.max(0, ...r.education.map((e) => width(e.title, strong, titlePt))) + 20
      const alignedEducation = r.education.length > 1 && r.education.every((e) =>
        e.title && e.subtitle && !e.link && !e.extraLinks?.length &&
        educationX + Math.max(width(e.subtitle, body, subPt), width(e.subtitle, slanted, subPt)) +
          (e.dates ? referenceGap + width(e.dates, dateFont, datePt) : 0) <= w)

      function entryText(text: string, font: PrimaryFont, pt: number, color: string, available: number, href?:string, subtitle = false): Row {
        const lines = !cjkBreakRe.test(text) && breakSpans([{text}], available - 0.8, (word) => width(word, font, pt))
        if (!lines || !lines.length || lines.some(([s]) => width(s.text,font,pt) > available))
          return paragraph(text, font, pt, color, 0, {width: available, link: href})
        const step = Math.max(linePt, pt * (human || book ? 1.25 : 1.2))
        return {
          height: lines.length * step,
          draw(y) {
            for (const [i,[s]] of lines.entries()) {
              if (i) markFlow('wrap',y,font,pt)
              else if (subtitle) markFlow('subtitle',y,font,pt)
              drawLine(s.text, font, pt, m, y, color, { lineBreak: false, link: href })
              y += step
            }
          }
        }
      }
      function entryRows(e: Entry, section: SectionKey) {
        const rows: Row[] = []
        const title = e.title.trim(),
          subtitle = e.subtitle.trim(),
          dates = e.dates.trim()
        const project = section === 'projects',
          education = section === 'education'
        const refs = [...new Set([e.link, ...(e.extraLinks ?? [])].filter((v): v is string => !!v))]
        const compactRefs = r.linkStyle !== 'URLs' && refs.length > 0
        const links = referenceRow(compactRefs ? refs : [])
        const orgFont: PrimaryFont =
          book || project || (!inline && !blueprint && preset !== 'Modern') ? slanted : body
        const tw = width(title, strong, titlePt),
          dw = width(dates, dateFont, datePt),
          sw = width(subtitle, orgFont, subPt)
        const dateSpace = dates ? dw + referenceGap : 0
        const linkSpace = links.width ? links.width + referenceGap : 0
        const titleFits = title && tw + dateSpace <= w
        const linkOnTop = titleFits && linkSpace && tw + dateSpace + linkSpace <= w
        const free = w - dateSpace - (linkOnTop ? linkSpace : 0)
        const alignSchool = education && alignedEducation
        const subInline =
          (r.structure
            ? r.structure.entries === 'Inline'
            : inline || blueprint || project || (education && (!classic || alignedEducation)) || preset === 'Ledger') &&
          subtitle &&
          tw + sw + 16 <= free
        const entryHeight = Math.max(linePt, titlePt * (human || book ? 1.27 : 1.21))
        if (titleFits) {
          rows.push({
            height: entryHeight,
            draw(y) {
              drawLine(title, strong, titlePt, m, y, ink, {
                lineBreak: false,
                link: e.link || undefined,
              })
              const baseline = ascent(strong, titlePt)
              const align = (font: PrimaryFont, pt: number) =>
                y + baseline - ascent(font, pt)
              if (subInline) {
                const col = alignSchool ? educationX : tw + 16
                if (!alignSchool) {
                  const mid = y + baseline - capHeight(orgFont, subPt) / 2
                  pdf.circle(m + tw + 8, mid, 0.92).fill('#8b8b8b')
                }
                drawLine(subtitle, orgFont, subPt, m + col, align(orgFont, subPt), muted, {
                  lineBreak: false,
                })
              }
              // Keep dates on one vertical axis, even when links are supplied.
              if (linkOnTop) {
                const top = align(body, refPt)
                links.draw(top, m + w - dateSpace - links.width)
              }
              if (dates)
                drawLine(dates, dateFont, datePt, m + w - dw, align(dateFont, datePt), muted, {
                  lineBreak: false,
                })
            },
          })
        } else if (title && dates && w - dateSpace >= w * 0.52) {
          const left = entryText(title, strong, titlePt, ink, w - dateSpace, e.link || undefined)
          rows.push({
            height: left.height,
            draw(y) {
              left.draw(y)
              drawLine(dates, dateFont, datePt, m + w - dw,
                y + ascent(strong,titlePt) - ascent(dateFont,datePt), muted, {lineBreak:false})
            }
          })
        } else {
          if (title) rows.push(entryText(title, strong, titlePt, ink, w, e.link || undefined))
          if (dates) rows.push(paragraph(dates, dateFont, datePt, muted, 0, { align: 'right' }))
        }
        const showSub = subtitle && !(titleFits && subInline)
        const pair = showSub && !linkOnTop && compactRefs && sw + linkSpace <= w
        if (showSub) {
          const sub = entryText(subtitle, orgFont, subPt, muted, w, undefined, !!title)
          rows.push(
            pair
              ? {
                  height: sub.height,
                  draw(y) {
                    sub.draw(y)
                    links.draw(y + ascent(orgFont,subPt) - ascent(body,refPt))
                  },
                }
              : sub,
          )
        }
        if (!linkOnTop && !pair && refs.length) {
          if (compactRefs && links.fits)
            rows.push({
              height: links.height,
              draw(y) {
                links.draw(y, m, true)
              },
            })
          else
            for (const target of refs) {
              const row = paragraph(target.replace(/^https?:\/\//i, ''), body, refPt, linkInk, 0, {
                link: target,
              })
              if (visualReview) row.draw = (y) => {
                pdf.rect(m, y + 2, w, row.height * 0.6).fill('#d2d6dc')
              }
              rows.push(row)
            }
        }
        for (const raw of e.details.split('\n')) {
          const bullet = raw.trim().replace(bulletPrefixRe, '')
          if (!bullet) continue
          const repository = normalizeGithubUrl(bullet)
          if (repository) {
            if (!refs.some((ref) => linkKey(ref) === linkKey(repository)))
              rows.push(paragraph(bullet, body, refPt, linkInk, 0, { link: repository }))
            continue
          }
          const plain =
            education &&
            !e.details.trim().includes('\n') &&
            /^(?:cgpa|gpa|grade|coursework|honou?rs|minor|major|thesis|relevant coursework)\b/i.test(
              bullet,
            )
          const p = rich(highlight(bullet), plain ? 0 : indent)
          rows.push(marked(p, 2.35 * k, !plain))
        }
        return rows
      }

      function textRows(section: SectionKey, text: string) {
        if (section === 'skills') {
          const skills = skillGroups(text)
          const labelWidth = Math.max(0, ...skills.map(({label}) => width(label,strong))) + 11
          // Keep wrapped values under one another. Fall back to run-in
          // labels for mixed lists or when a label would consume the page.
          const columns = skills.length > 1 && skills.every(s => s.label && s.value) &&
            labelWidth <= w * 0.31 && (!inline || skills.every(s =>
              width(s.value) <= w - labelWidth || width(s.label + ' ',strong) + width(s.value) > w - 1))
          return skills.map(({ label, value }) => {
            if (columns) {
              const items = rich([{text:value}], labelWidth)
              return marked({
                height: items.height,
                draw(y) {
                  drawLine(label, strong, size, m, y + baselineShift(body,strong,size), ink, {lineBreak:false})
                  items.draw(y)
                }
              }, 1.7 * k, false)
            }
            const p = rich(
              label ? [{ text: label + ' ', bold: true }, { text: value }] : [{ text: value }],
              0, 0, false,
            )
            return marked(p, 1.45 * k, false)
          })
        }
        if (section === 'credentials') {
          const list = text
            .split('\n')
            .map((s) => s.trim().replace(bulletPrefixRe, ''))
            .filter(Boolean)
          return list.map((line) => {
            const link = r.credentialLinks?.find((l) => l.text === line)
            const refs = referenceRow(link ? [link.url] : [], 'Certificate')
            const p = rich(
              r.emphasis === 'Skills' ? [{ text: line }] : highlight(line),
              indent,
              link ? refs.width + referenceGap : 0,
            )
            return marked(
              link
                ? {
                    height: p.height,
                    draw(y) {
                      p.draw(y)
                      refs.draw(y + ascent(body,size) - ascent(body,refPt))
                    },
                  }
                : p,
              1.6 * k,
              true,
            )
          })
        }
        return text
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => rich(highlight(line, true)))
      }

      let summaryLines = 0
      const sectionNames: string[] = []
      for (const section of order) {
        const value = r[section]
        if (!value) continue
        const entries =
          typeof value === 'string'
            ? value.trim()
              ? [textRows(section, value.trim())]
              : []
            : value.map((e) => entryRows(e, section))
        let visible = 0
        let sectionHeading: Row | undefined
        for (const [index, rows] of entries.entries()) {
          if (!rows.length) continue
          const i = visible++
          if (!i) {
            if (section === 'summary') summaryLines = Math.round(sum(rows) / linePt)
            sectionNames.push(sectionName(r, section))
            sectionHeading = heading(section)
            rows.unshift(sectionHeading)
            // The numbered margin takes real space even when its section is one line.
            if (rail && sum(rows) < railHeight) rows.push({ height: railHeight - sum(rows), draw() {} })
          }
          const total = sum(rows)
          const firstBullet = rows.findIndex((row) => row.bullet)
          const intro = firstBullet < 0 ? total : sum(rows.slice(0, firstBullet + 1))
          // Short entries travel together. For longer ones protect the title,
          // subtitle, URL and first bullet before allowing a page break.
          const keep = total < height * 0.24 ? total : Math.min(intro, height * 0.5)
          groups.push({
            id: section + '.' + index,
            continuation: i ? sectionHeading : undefined,
            gap: i
              ? (section === 'education' && (alignedEducation || blueprint) && !r.education.some(e=>e.details) ? 3.8 : 9.7) * k
              : r.sectionGap && r.sectionGap !== 'Auto' ? Number(r.sectionGap)
              : (rail && !inline ? 17 : 13.7) * k,
            rows,
            keep,
          })
        }
      }
      const usedHeight = groups.reduce((n, g) => n + g.gap + sum(g.rows), 0)
      return { groups, m: edge, height, size, linePt, usedHeight, summaryLines, sectionNames }
    }

    // Measure real text, including links and emphasized words. Prefer the template's
    // full layout. A modest change in type size can save an entire wrapped line.
    const compact = { margin: 24, size: 10, spacing: 0.47, inline: true }
    const normal = human ? 11.75 : book ? 11.25 : 11
    const autoSize = !r.bodySize || r.bodySize === 'Auto'
    const profiles: Density[] = r.compact
      ? [compact]
      : [
          { margin: d.margin, size: normal, spacing: d.gap * 1.12, inline: false },
          { margin: d.margin, size: normal - 0.5, spacing: d.gap, inline: false },
          {
            margin: Math.min(37, d.margin),
            size: Math.max(10, normal - 1),
            spacing: d.gap * 0.88,
            inline: false,
          },
          { margin: Math.min(35, d.margin), size: 10, spacing: 0.71, inline: false },
          { margin: 35, size: normal - 0.5, spacing: 0.86, inline: true },
          { margin: 32, size: Math.max(10, normal - 1), spacing: 0.74, inline: true },
          { margin: 30, size: 10, spacing: 0.62, inline: true },
          { margin: 27, size: 10, spacing: 0.54, inline: true },
          compact,
        ]
    const plans = []
    for (const profile of profiles) {
      const settings = {
        ...profile,
        size: !autoSize ? Number(r.bodySize) : profile.size,
        margin:
          r.margins && r.margins !== 'Auto'
            ? { Narrow: 24, Standard: 36, Wide: 48 }[r.margins]
            : profile.margin,
      }
      const plan = measure(settings)
      plans.push({ ...plan, settings })
      if (plan.usedHeight <= plan.height) break
    }
    const last = plans[plans.length - 1]
    const pages = Math.max(1, Math.ceil(last.usedHeight / last.height))
    // Leave room for keeping whole entries together on multi-page résumés.
    const initial =
      pages === 1 ? last : (plans.find((p) => p.usedHeight / p.height <= pages * 0.87) ?? last)
    let chosen: ReturnType<typeof measure> = initial
    if (!r.compact && pages === 1 && initial.usedHeight < initial.height * 0.9) {
      const spread = (settings: Density) => {
        const plan = measure(settings)
        if (plan.usedHeight <= plan.height * 0.99 && plan.usedHeight > chosen.usedHeight) chosen = plan
      }
      // Keep typography restrained even for a nearly empty form. Expand the
      // line spacing and inter-section gaps together, without adding blank rows.
      const scale = initial.usedHeight / initial.height
      const roomier = {
        ...initial.settings,
        spacing: Math.min(1.38, initial.settings.spacing + (0.95 - scale) * 3.6),
      }
      spread(roomier)
      if (autoSize && chosen.usedHeight < chosen.height * 0.9) {
        spread({ ...roomier, size: Math.min(human ? 12 : 11.75, initial.size + 0.5) })
      }
    }
    const { m, height, groups, size } = chosen
    const stats = contentStats(r)
    layout.wordCount = stats.wordCount
    layout.bulletCount = stats.bulletCount
    layout.availableLines = Math.max(0, Math.floor((height - chosen.usedHeight) / chosen.linePt))
    layout.summaryLines = chosen.summaryLines
    layout.sectionNames = chosen.sectionNames
    layout.bodyPt = size
    layout.autoFit = !r.compact && initial !== plans[0]
    layout.overflowLines = Math.max(0, Math.ceil((last.usedHeight - last.height) / last.linePt))

    let y = m
    const fill = () => Math.min(100, Math.max(0, Math.round(((y - m) / height) * 100)))
    function startPage() {
      pdf.page.margins = { left: m, right: m, top: m, bottom: m }
      pdf.x = pdf.y = y = m
    }
    startPage()
    let breakFill: number | undefined
    pdf.on('pageAdded', () => {
      if (layout.pages >= maxPages) throw pageLimit
      layout.pages++
      layout.fill.push(breakFill ?? 100)
      breakFill = undefined
      startPage()
    })
    function newPage() {
      breakFill = fill()
      pdf.addPage()
    }
    const options = pagePlans(groups, height, pages)
    const selected = options.find(p => p.starts.join() === r.pageBreaks?.join()) ?? options[0]
    if (selected) {
      layout.pagePlans = options
      layout.pageStarts = selected.starts
    }
    let remaining = chosen.usedHeight
    for (const group of groups) {
      const groupHeight = group.gap + sum(group.rows)
      // If the final page would contain a handful of lines, move complete
      // entries onto it, leaving at least 62% of this page occupied.
      const balance =
        y > m + height * 0.62 &&
        remaining < height * 0.85 &&
        y + remaining > m + height + 0.01 &&
        y + groupHeight > m + height * 0.73
      remaining -= groupHeight
      if (selected && group.id && selected.starts.includes(group.id)) {
        newPage()
        if (group.continuation) {
          group.continuation.draw(y)
          y += group.continuation.height
        }
      } else if (!selected && (balance || (y > m && y + group.gap + group.keep > m + height))) {
        newPage()
      } else y += group.gap
      for (const row of group.rows) {
        if (y > m && y + Math.min(row.height, height * 0.4) > m + height) newPage()
        const start = layout.pages
        row.draw(y)
        // Extremely long paragraphs may span multiple pages inside PDFKit.
        if (layout.pages !== start) {
          if (row.bullet) layout.splits++
          y = pdf.y
        } else y += row.height
      }
    }
    layout.fill.push(fill())
    if (layout.pages !== pages) {
      delete layout.pagePlans
      delete layout.pageStarts
    }
    if (layout.pages > 1) {
      for (let i = 0; i < layout.pages; i++) {
        pdf.switchToPage(i)
        const label = i + 1 + ' / ' + layout.pages
        face('body', 8, muted)
        pdf.text(label, pdf.page.width - m - pdf.widthOfString(label), pdf.page.height - m / 2 - 5, {
          lineBreak: false,
        })
      }
      if (fill() < 28) layout.warnings.push('The last page is nearly empty. Try tightening the spacing.')
    }
    if (layout.splits) layout.warnings.push('One point runs onto the next page. Try making it shorter.')
    const longest = longestBullet(r)
    if (longest)
      layout.warnings.push(
        longest.label +
          ' is ' +
          longest.value.length +
          ' characters. Try starting with the result and cutting a few words.',
      )
    if (r.summary.trim() && order.find(key => r[key]?.length) !== 'summary')
      layout.warnings.push('Your summary appears below other sections. Move it under your name to introduce your experience.')
    if (r.summary.split(/[.!?]\s+/).some(line => line.trim().split(/\s+/).length > 28))
      layout.warnings.push('A sentence in your summary is hard to scan. Try one achievement per sentence.')
    else if (r.summary.trim().split(/\s+/).length > 45)
      layout.warnings.push('Your summary is over 45 words. Keep the highlights that matter most for this job.')
    if (!r.name.trim() || !r.contact.trim())
      layout.warnings.push('Complete your name and contact details before sharing.')
    if (layout.pages === 1 && fill() < 74 && stats.wordCount > 0)
      layout.warnings.push(contentQuestion(r))
    layout.warnings.push(...writingAdvice(r))
    if (r.credentialLinks?.some((l) => !certificateLines(r.credentials).includes(l.text)))
      layout.warnings.push(
        'A certificate link has no matching line. Update the link in Edit before sharing.',
      )
    layout.warnings.unshift(...missingGlyphWarnings(r, body, strong, nameFace))
    Object.assign(pdf.info, { StudioDesign: encodeDesign(r, positions,flow) })
    pdf.end()
  })
}
