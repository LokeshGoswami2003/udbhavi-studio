import type { PdfDesign } from '../shared/pdfDesign.ts'
import { strFromU8, unzipSync } from 'fflate'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { normalizeGithubUrl } from '../shared/contact.ts'
import { bullet, dateParts, heading, safeLink, sameLink, type ImportLine } from './importText.ts'

type Run = { text: string; x: number; y: number; end: number; height: number; font: string }
type Row = { y: number; parts: Run[]; marginHeading?: boolean }
type Link = { url: string; rect: number[] }

// PDF text comes in drawing order and font changes split a word into runs.
// Preserve real gaps (role / company / dates) while rejoining adjacent fragments.
function joinRuns(parts: Run[]) {
  let text = ''
  let previous: Run | undefined
  // Icon fonts often map a contact icon to an ordinary character. Only remove
  // a repeated font used exclusively for isolated glyphs on a contact line.
  const contact = parts.some((p) => /@|linkedin|github|portfolio|leetcode|https?:/i.test(p.text))
  const icons = new Set<string>()
  if (contact) {
    const candidates = new Map<string, number>()
    for (const p of parts) {
      const count = candidates.get(p.font) ?? 0
      candidates.set(p.font, p.text.length === 1 && !/[\d|+]/.test(p.text) ? count + 1 : -Infinity)
    }
    for (const [font, count] of candidates) if (count >= 2) icons.add(font)
  }
  for (const p of parts) {
    if (icons.has(p.font)) {
      if (text) text += '\t'
      previous = undefined
      continue
    }
    if (previous) {
      const unit = Math.min(p.height, previous.height)
      const gap = p.x - previous.end
      if (gap >= unit * 1.1 && !bullet.test(previous.text)) text += '\t'
      else if (gap > unit * 0.1 || /\s$/.test(text) || /^\s/.test(p.text)) text += ' '
    }
    text += p.text
    previous = p
  }
  return text
    .replace(/ +/g, ' ')
    .replace(/ *\t */g, '\t')
    .trim()
}

// A narrow numbered margin is a series of section labels, not a second
// column of body text. Require a sequence and a separate left-aligned heading
// below each number before reordering the page. Dates and numbered lists
// shouldn't trigger this treatment.
function numberedMargin(rows: Row[], width: number, studio = false) {
  const numbers = rows.flatMap(({ parts }, i) => {
    const p = parts[0]
    return p.x < width * 0.125 && p.height < 10 && /^0[1-9]$|^1[0-2]$/.test(p.text.trim()) ? [i] : []
  })
  if (!numbers.length) return
  const x = rows[numbers[0]].parts[0].x
  if (
    numbers.some(
      (i, n) =>
        Math.abs(rows[i].parts[0].x - x) > 1 ||
        (n && Number(rows[i].parts[0].text) !== Number(rows[numbers[n - 1]].parts[0].text) + 1),
    )
  )
    return
  const result = rows.slice(0, numbers[0])
  for (const [n, index] of numbers.entries()) {
    const block = rows.slice(index, numbers[n + 1])
    const labels = block.slice(1).flatMap((row) => row.parts.filter((p) => Math.abs(p.x - x) < 1))
    const label = labels.map((p) => p.text.trim()).join(' ')
    if (
      !label ||
      label.length > 50 ||
      label.toUpperCase() !== label ||
      labels.some((p) => p.height > 10 || p.end > x + 90) ||
      (numbers.length === 1 && !studio && !heading(label))
    )
      return
    result.push({ y: block[0].y + 1, parts: [{ ...labels[0], text: label }], marginHeading: true })
    for (const row of block) {
      const parts = row.parts.filter((p) => Math.abs(p.x - x) >= 1)
      if (parts.some((p) => p.x < x + 87)) return
      // The narrow margin labels do not share a baseline with the body.
      if (parts.length) result.push({ y: parts[0].y, parts })
    }
  }
  return result
}

// Only split a sidebar from the main column if each has real section
// headings and there is a persistent, empty gutter. Right-aligned dates alone
// must not cause a single-column document to reorder itself.
function readingOrder(rows: Row[], width: number) {
  const candidates = new Map<number, number>()
  for (const { parts } of rows)
    for (const p of parts) {
      if (p.x < width * 0.24 || p.x > width * 0.76) continue
      const x = Math.round(p.x)
      candidates.set(x, (candidates.get(x) ?? 0) + 1)
    }
  for (const [x, count] of [...candidates].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
    if (count < 3) break
    const divider = x - 5
    const left: Row[] = [],
      right: Row[] = [],
      header: Row[] = [],
      footer: Row[] = []
    let split = false,
      valid = true
    for (const [index, row] of rows.entries()) {
      const a = row.parts.filter((p) => p.x < divider)
      const b = row.parts.slice(a.length)
      if (!split && (heading(joinRuns(a)) || heading(joinRuns(b)))) split = true
      if (!split) {
        header.push(row)
        continue
      }
      if (a.some((p) => p.end > divider)) {
        // Some sidebars stop above a full-width section at the bottom.
        // A wide line can end the columns only after a standalone heading.
        const last = left.at(-1)
        if (last && heading(joinRuns(last.parts)) && last.y < (right.at(-1)?.y ?? -Infinity) &&
            !rows.slice(index).some(r => r.parts.some(p => Math.abs(p.x - x) < 2))) {
          footer.push(left.pop()!, ...rows.slice(index))
          break
        }
        valid = false
        break
      }
      if (a.length) left.push({ y: row.y, parts: a })
      if (b.length) right.push({ y: row.y, parts: b })
    }
    if (
      valid &&
      [left, right].every((col) => col.length >= 3 && col.some((r) => heading(joinRuns(r.parts))))
    )
      return [...header, ...left, ...right, ...footer]
  }
  return rows
}

type PageTail = { x:number; height:number; line:ImportLine }

// Carry a single unfinished bullet across adjacent pages of this document.
// Pages that start with a section, title row, or fresh bullet reset it.
export async function pdfDocumentLines(
  pdf: PDFDocumentProxy,
  design?: PdfDesign,
  onPage?: (page: number, total: number) => void,
  scan?: (page: PDFPageProxy) => Promise<ImportLine[]>,
) {
  const lines:ImportLine[]=[]
  const links=new Set<string>()
  let tail: PageTail | undefined
  for (let n=1; n<=pdf.numPages;n++) {
    onPage?.(n, pdf.numPages)
    const original = await pdf.getPage(n)
    const page = await pdfLines(original,design,tail)
    // A page number alone is not useful text. Never OCR over actual paragraphs.
    if (scan && !page.lines.some(line => /[\p{L}]{2}/u.test(line.text) && !/^page \d+( of \d+)?$/i.test(line.text)))
      lines.push(...await scan(original))
    else lines.push(...page.lines)
    for (const url of page.links) links.add(url)
    tail=page.tail
  }
  return {lines,links:[...links]}
}

export async function pdfLines(page: PDFPageProxy, design?: PdfDesign, prior?:PageTail) {
  const rows: Row[] = []
  let count = 0
  for (const item of (await page.getTextContent()).items) {
    if (!('str' in item) || !item.str.trim()) continue
    count += item.str.length
    if (count > 30000 || rows.length > 900)
      throw new Error('Too much text on one page. Use a simpler file.')
    const [, , , , x, y] = item.transform
    const height = item.height || 10
    // In numbered layouts a margin label can be within a few points of a
    // bullet. Prefer the marker's exact baseline over the first nearby row.
    let row: Row | undefined
    let distance = Math.min(3.2, height * 0.3)
    for (const candidate of rows) {
      const delta = Math.abs(candidate.y - y)
      if (delta >= distance) continue
      row = candidate
      distance = delta
      if (delta < 0.05) break
    }
    if (!row) {
      row = { y, parts: [] }
      rows.push(row)
    }
    row.parts.push({ x, y, end: x + item.width, height, font: item.fontName, text: item.str })
  }
  rows.sort((a, b) => b.y - a.y)
  for (const row of rows) row.parts.sort((a, b) => a.x - b.x)
  const links: Link[] = (await page.getAnnotations())
    .filter((a) => a.url && safeLink(a.url) && a.rect?.length === 4)
    .map((a) => ({
      url: a.url,
      rect: [
        Math.min(a.rect[0], a.rect[2]),
        Math.min(a.rect[1], a.rect[3]),
        Math.max(a.rect[0], a.rect[2]),
        Math.max(a.rect[1], a.rect[3]),
      ],
    }))
  const lines: ImportLine[] = []
  const bounds = page.view
  const width = bounds[2] - bounds[0]
  const left = Math.min(...rows.map((r) => r.parts[0].x))
  const right = Math.max(...rows.map((r) => r.parts.at(-1)!.end))
  const category = /^[\p{L}][\p{L}\d &+,/().-]{0,80}:\s/u
  let prev: { x: number; end: number; y: number; line: ImportLine } | undefined
  let tail: PageTail | undefined
  let inSkills = false
  let prevIsHeading = false
  const marks = design?.positions.filter(([, n]) => n === page.pageNumber)
  const flow = design?.flow?.filter(([n]) => n === page.pageNumber)
  const margin = numberedMargin(rows, width, design?.settings.template === 'Studio')
  const ordered = margin ?? readingOrder(rows, width)
  // Learn the typography of real headings on this page. A short all-caps
  // label such as VOLUNTEER FINANCE should start its own section, but only
  // if two other headings share its exact font, size and left edge.
  const signature = (p: Run) => [p.font, p.height.toFixed(1), Math.round(p.x)].join(':')
  const styles = new Map<string, Set<string>>()
  for (const row of ordered) {
    const text = joinRuns(row.parts)
    const dateOrBody = /[\t:]/.test(text) || bullet.test(text)
    if (dateOrBody || !heading(text)) continue
    const key = signature(row.parts[0])
    const known = styles.get(key) ?? new Set()
    known.add(text.toLowerCase())
    styles.set(key, known)
  }
  // A TeX line-end dash may be discretionary (sys-tems) or lexical
  // (low-latency). Only join words attested elsewhere on this page or
  // common unambiguous line breaks. Preserve other compound terms.
  const tokens = new Set(
    ordered.flatMap(
      (row) =>
        joinRuns(row.parts)
          .toLowerCase()
          .match(/\p{L}{4,}/gu) ?? [],
    ),
  )
  const common = new Set([
    'systems',
    'dynamic',
    'development',
    'applications',
    'management',
    'authentication',
    'integration',
    'infrastructure',
    'performance',
    'engineering',
    'communication',
    'technologies',
    'implementation',
    'experience',
    'software',
    'distributed',
  ])

  for (const [index, { y, parts, marginHeading }] of ordered.entries()) {
    // Symbol fonts can sit on a separate baseline from the adjacent contact row.
    if (
      parts.length >= 2 &&
      parts.every((p) => p.text.trim().length === 1 && !/\d/.test(p.text)) &&
      [ordered[index - 1], ordered[index + 1]].some(
        (row) =>
          row &&
          Math.abs(row.y - y) < parts[0].height &&
          row.parts.some((p) => /@|linkedin|github|portfolio|leetcode/i.test(p.text)),
      )
    )
      continue
    const text = joinRuns(parts)
    if (!text || ((y < bounds[1] + 65 || y > bounds[3] - 65) &&
      /^(?:.{1,80}\s*[|·\t]\s*page\s*|page\s*)?\d+\s*(?:\/|of)\s*\d+$/i.test(text))) continue
    const { x, height } = parts[0]
    const end = parts.at(-1)!.end
    const urls = links
      .filter(
        ({ rect: [xmin, ymin, xmax, ymax] }) =>
          xmin < end && xmax > x && ymin <= y + height * 0.65 && ymax >= y - height * 0.15,
      )
      .sort((a, b) => a.rect[0] - b.rect[0])
      .map((link) => link.url)
    const standaloneLink = Boolean(normalizeGithubUrl(text)) ||
      urls.some((u) => sameLink(u, text) || (prev?.line.links?.includes(u) && u.includes(text)))
    const colon = text.indexOf(':')
    const inline = colon > 0 && colon < 60 && !bullet.test(text)
    const prefix = inline ? heading(text.slice(0, colon)) : undefined
    // SQL, AWS and similar standalone skills can share a heading's font
    // and left edge in plain or sidebar layouts. Known headings still win.
    const customTitle: boolean =
      !(inSkills && /^[\p{Lu}]{2,12}$/u.test(text)) &&
      (page.pageNumber !== 1 || index > 0) &&
      (styles.get(signature(parts[0]))?.size ?? 0) >= 2 &&
      /^[\p{Lu}][\p{Lu} &'’/()-]{2,39}$/u.test(text)
    const sectionKey =
      marks && (!margin || marginHeading) && text.length <= 40 && !text.includes('\t') && !urls.length
        ? marks.find(([, , baseline]) => Math.abs(baseline - y) < 2)?.[0]
        : undefined
    const fullHeading: ReturnType<typeof heading> = heading(text) ?? (customTitle || sectionKey ? 'custom' : undefined)
    const lineSection: ReturnType<typeof heading> =
      fullHeading ?? (prefix === 'other' || inSkills ? undefined : prefix)
    // Wrapped bullets usually have a hanging indent. Older geometric bullets
    // have no glyph and may leave a short continuation at the same inset.
    // Flush-left skills paragraphs also wrap near the right margin without commas.
    const dx = prev ? x - prev.x : 0
    const kind = flow?.find(([, base]) => Math.abs(y - base) < 1.5)?.[2]
    const continued = prior && (!prev || prev.line===prior.line) &&
      (!prev ? bounds[3]-y < 100 : prev.y>y && prev.y-y < height*1.65 && prev.end>=right-height*8) &&
      Math.abs(x-prior.x)<1.5 && Math.abs(height-prior.height)<0.5 &&
      !lineSection && !kind && !bullet.test(text) && !text.includes('\t') && !standaloneLink
    tail=undefined
    // Wrapped job titles continue in the left column, before any dates or
    // references on the first line. Only join physically adjacent fragments.
    const previousPart = ordered[index - 1]?.parts[0]
    const wrappedHeader = !design && !kind && previousPart && prev &&
      /\t[^\t]*(?:19|20)\d{2}/.test(prev.line.text) &&
      signature(previousPart) === signature(parts[0]) &&
      !bullet.test(prev.line.text) && !standaloneLink && !/\d{4}/.test(text)
    if (
      (kind === 'wrap' || wrappedHeader) &&
      prev &&
      !prevIsHeading &&
      !fullHeading &&
      !bullet.test(text) &&
      Math.abs(dx) < 1.5 &&
      prev.y > y &&
      prev.y - y < height * 1.85 &&
      !text.includes('\t')
    ) {
      const columns = prev.line.text.split('\t')
      columns[0] += ' ' + text
      prev.line.text = columns.join('\t')
      if (urls.length) prev.line.links = [...new Set([...(prev.line.links ?? []), ...urls])]
      prev = { x, end, y, line: prev.line }
      continue
    }
    const priorText = prev?.line.text ?? ''
    const linkCaption = prev?.line.links?.length
      ? (priorText.match(/\t(?:certificate|credential|verify|view|link)$/i)?.[0] ?? '')
      : ''
    // In a compact rail layout the next job can start only 1.6 lines
    // below a full bullet. A fresh column or a new title at the marker's
    // left edge is not a hanging continuation of that bullet.
    const nextEntry = bullet.test(priorText) && (
      text.includes('\t') ||
      (previousPart && bullet.test(previousPart.text) && dx < height * 0.45 && previousPart.font !== parts[0].font)
    )
    const wrap =
      prev &&
      !kind &&
      !nextEntry &&
      !prevIsHeading &&
      !prev.line.subtitle &&
      !(inSkills && category.test(text)) &&
      prev.y > y &&
      prev.y - y < height * 1.65 &&
      !fullHeading &&
      !bullet.test(text) &&
      !standaloneLink &&
      ((bullet.test(prev.line.text) && dx >= height * 0.45 && dx <= height * 3.2) ||
        (Math.abs(dx) < 1.5 && x > left + height * 0.45 &&
          /\p{L}-$/u.test(prev.line.text) && /^\p{Ll}/u.test(text)) ||
        (Math.abs(dx) < 1.5 &&
          prev.end - prev.x > height * 10 &&
          (prev.end >= right - height * 8 ||
            (prev.end > left + (right - left) * 0.66 &&
              /^\p{Ll}/u.test(text) &&
              text.length < 60 &&
              !text.includes('\t'))) &&
          x > left + height * 0.45 &&
          (bullet.test(prev.line.text) || !/[.!?]$/.test(prev.line.text)) &&
          !priorText.slice(0,priorText.length-linkCaption.length).includes('\t')) ||
        (!prevIsHeading &&
          /^(?:cgpa|gpa|grade|coursework|honou?rs|minor|major|thesis|relevant coursework)\b/i.test(
            prev.line.text,
          ) &&
          !prev.line.text.includes('\t') &&
          Math.abs(dx) < 1.5 &&
          prev.end >= left + (right - left) * 0.65 &&
          !text.includes('\t')) ||
        (inSkills &&
          !prevIsHeading &&
          !bullet.test(prev.line.text) &&
          !category.test(text) &&
          ((Math.abs(dx) < 1.5 && prev.end >= right - height * 7 && !prev.line.text.includes('\t')) ||
            (category.test(prev.line.text) && dx > height && dx < width * 0.3) ||
            (category.test(prev.line.text) && x > left + height && Math.abs(dx) < 1.5))))
    const line: ImportLine = continued && prior ? prior.line : prev && wrap ? prev.line : { text: '' }
    if (!line.text) lines.push(line)
    if (sectionKey) line.sectionKey = sectionKey
    if (kind === 'subtitle') line.subtitle = true
    if (customTitle && !heading(text)) line.sectionTitle = true
    // On a wrapped credential, the right-aligned link is drawn on the
    // first line. Keep it at the end of the assembled logical row.
    const caption = wrap ? linkCaption : ''
    if (caption) line.text = line.text.slice(0, -caption.length)
    if (line.text.endsWith('-')) {
      const prefix = line.text.match(/(\p{L}+)-$/u)?.[1]
      const suffix = text.match(/^(\p{Ll}+)/u)?.[1]
      if (prefix && suffix) {
        const word = (prefix + suffix).toLowerCase()
        if (tokens.has(word) || common.has(word)) line.text = line.text.slice(0, -1) + '\u00ad'
      }
    }
    const space = line.text && !/[\u00ad/-]$/.test(line.text) ? ' ' : ''
    line.text = line.text.replace(/\u00ad$/, '') + space + text + caption
    if (urls.length) line.links = [...new Set([...(line.links ?? []), ...urls])]
    prev = { x, end, y, line }
    // Require a wrapped body line near both the bottom and right margin.
    // A short bullet ending a page must not swallow a new undated role.
    if ((continued || wrap) && bullet.test(line.text) && y-bounds[1]<95 &&
      end>=right-height*8 && end-x>width*0.45)
      tail={x,height,line}
    if (lineSection) inSkills = lineSection === 'skills'
    prevIsHeading = Boolean(fullHeading)
  }
  return { lines, links: links.map((a) => a.url), tail }
}

// Resume tables usually contain either a job header with a separate date
// cell, or two independent columns. Only reorder the latter with headings
// on both sides. Keep empty cells in the grid and keep links with each line.
function tableLines(rows: ImportLine[][][]) {
  if (rows.length > 1 && rows.every(row => row.length === 2)) {
    const columns = [0, 1].map(index => rows.flatMap(row => row[index]))
    if (columns.every(column => column.some(line => heading(line.text))))
      return columns.flat()
  }
  return rows.flatMap(cells => {
    const nonempty = cells.filter(cell => cell.length)
    if (nonempty.length < 2 || nonempty.length > 4) return cells.flat()
    const dates = nonempty.find(cell => {
      if (cell.length !== 1) return false
      const {dates, body} = dateParts(cell[0].text, true)
      return !!dates && !body
    })
    const fields = nonempty.filter(cell => cell !== dates)
    if (!dates || fields.some(cell => bullet.test(cell[0].text) || heading(cell[0].text))) return cells.flat()
    const header = [...fields.map(cell=>cell[0]), dates[0]]
    return [{text:header.map(line=>line.text).join('\t'),links:header.flatMap(line=>line.links ?? [])},
      ...fields.flatMap(cell=>cell.slice(1))]
  })
}

export function docxLines(data: Uint8Array) {
  let budget = 8000000
  const parts = unzipSync(data, {
    filter: (f) => {
      if (!/^word\/(?:_rels\/)?(?:document|header\d*|footer\d*)\.xml(?:\.rels)?$/.test(f.name))
        return false
      budget -= f.originalSize
      if (budget < 0) throw new Error('Document too large.')
      return true
    },
  })
  const xml = (name: string) => {
    const doc = new DOMParser().parseFromString(strFromU8(parts[name]), 'application/xml')
    if (doc.getElementsByTagName('parsererror').length)
      throw new Error('Unreadable DOCX. Save a new copy or import a PDF instead.')
    return doc
  }
  const lines: ImportLine[] = []
  const links: string[] = []
  const names = Object.keys(parts)
  const files = [
    ...names.filter((n) => /^word\/header/.test(n)),
    'word/document.xml',
    ...names.filter((n) => /^word\/footer/.test(n)),
  ]
  for (const file of files) {
    if (!parts[file]) continue
    const rel = file.replace('word/', 'word/_rels/') + '.rels'
    const urls = new Map<string, string>()
    if (parts[rel])
      for (const el of xml(rel).getElementsByTagNameNS('*', 'Relationship')) {
        const url = el.getAttribute('Target') ?? ''
        if (el.getAttribute('Type')?.endsWith('/hyperlink') && safeLink(url)) {
          urls.set(el.getAttribute('Id') ?? '', url)
        }
      }
    let table: Element | null = null
    let lastRow: Element | null = null
    let lastCell: Element | null = null
    let grid: ImportLine[][][] = []
    function flush() {
      if (grid.length) lines.push(...tableLines(grid))
      grid = []
      lastRow = lastCell = null
    }
    for (const p of xml(file).getElementsByTagNameNS('*', 'p')) {
      if (p.closest('del, moveFrom, Fallback')) continue
      const parent = p.closest('tbl')
      if (parent !== table) {
        flush()
        table = parent
      }
      const row = p.closest('tr')
      const cell = p.closest('tc')
      let output = lines
      if (table && row && cell) {
        if (row !== lastRow) {
          grid.push([])
          lastRow = row
        }
        if (cell !== lastCell) {
          grid.at(-1)!.push([])
          lastCell = cell
        }
        output = grid.at(-1)!.at(-1)!
      }
      const refs: string[] = []
      let text = ''
      for (const n of p.getElementsByTagName('*')) {
        // Nested text boxes contain their own paragraphs. Read each run
        // once and omit tracked deletions and duplicate fallback shapes.
        if (n.closest('p') !== p || n.closest('del, moveFrom, Fallback')) continue
        if (n.localName === 't') text += n.textContent
        else if (n.localName === 'tab') text += '\t'
        else if (n.localName === 'br' || n.localName === 'cr') text += '\n'
        else if (n.localName === 'hyperlink') {
          const url = urls.get(
            Array.from(n.attributes).find((attr) => attr.localName === 'id')?.value ?? '',
          )
          if (url) {
            refs.push(url)
            links.push(url)
          }
        }
      }
      if (p.getElementsByTagNameNS('*', 'numPr').length && !bullet.test(text)) text = '• ' + text
      for (const line of text.split('\n')) if (line.trim()) output.push({ text: line.trim(), links: refs })
    }
    flush()
  }
  return { lines, links }
}
