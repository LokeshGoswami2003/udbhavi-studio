import PDFDocument from 'pdfkit'
import { createRequire } from 'node:module'
import { labels, type Layout, type Resume } from '../shared/resume.ts'
import { designs, accents, type Block } from '../shared/templates.ts'
const resolve = createRequire(import.meta.url).resolve
const fonts = {
  body: resolve('@fontsource/inter/files/inter-latin-400-normal.woff'),
  bold: resolve('@fontsource/inter/files/inter-latin-600-normal.woff'),
  serif: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-600-normal.woff'),
  book: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-400-normal.woff'),
}

export async function renderPDF(r: Resume) {
  return (await compose(r)).pdf
}

// Collect measurements in the same pass that produces the PDF. PDFKit can also
// start pages inside text(), so count its page events, not estimated text lengths.
export function compose(r: Resume): Promise<{ pdf: Buffer; layout: Layout }> {
  return new Promise((done, fail) => {
    const d = designs[r.template]
    const m = r.compact ? 30 : d.margin
    const pdf = new PDFDocument({
      size: 'A4',
      margin: m,
      info: { Title: r.name + ' – Resume', Creator: 'Udbhavi Studio' },
    })
    const chunks: Buffer[] = []
    const layout: Layout = { pages: 1, fill: [], splits: 0, warnings: [] }
    pdf
      .on('data', (data) => chunks.push(data))
      .on('end', () => done({ pdf: Buffer.concat(chunks), layout }))
      .on('error', fail)
    for (const [key, path] of Object.entries(fonts)) pdf.registerFont(key, path)
    const w = pdf.page.width - 2 * m,
      height = pdf.page.height - 2 * m
    const accent = accents[r.accent ?? d.accent]
    const ink = '#182423',
      muted = '#485451',
      k = r.compact ? Math.min(0.69, d.gap * 0.78) : d.gap
    const book = (r.typeface ?? d.font) === 'Serif'
    const body = book ? 'book' : 'body',
      strong = book ? 'serif' : 'bold',
      size = (book ? 10.3 : 10) - (r.compact ? 0.45 : 0)
    const center = d.head === 'center'
    const fill = () => Math.min(100, Math.max(0, Math.round(((pdf.y - m) / height) * 100)))
    function decorate() {
      if (d.style === 'stripe') pdf.rect(0, 0, 10, pdf.page.height).fill(accent)
    }
    decorate()
    let breakFill: number | undefined
    pdf.on('pageAdded', () => {
      layout.pages++
      layout.fill.push(breakFill ?? 100)
      breakFill = undefined
      decorate()
    })
    function room(n: number) {
      if (pdf.y + n > pdf.page.height - m && pdf.y > m) {
        breakFill = fill()
        pdf.addPage()
      }
    }
    function gap(n: number) {
      pdf.y += n * k
    }
    function face(font: string, pt: number, color = ink) {
      return pdf.font(font).fontSize(pt).fillColor(color)
    }
    function line(
      text: string,
      font = body,
      pt = size,
      color = ink,
      offset = 0,
      align: 'left' | 'center' = 'left',
    ) {
      face(font, pt, color).text(text, m + offset, pdf.y, {
        width: w - offset,
        lineGap: 1.35 * k,
        align,
      })
    }
    function rule(y: number, start = m, color = accent, weight = 0.7) {
      pdf
        .moveTo(start, y)
        .lineTo(m + w, y)
        .strokeColor(color)
        .lineWidth(weight)
        .stroke()
    }
    let count = 0
    function heading(section: Block) {
      count++
      gap(15)
      const y = pdf.y
      const name = labels[section]
      const opts = { characterSpacing: 0.55, lineBreak: false }
      let x = m,
        label = name.toUpperCase(),
        dy = 0
      face('bold', 9.3, accent)
      switch (d.style) {
        case 'rule':
          rule(y + 6, m + pdf.widthOfString(label, opts) + 11, '#a9bbb6')
          break
        case 'underline':
          if (r.template === 'Blueprint') {
            face('serif', 10.5, accent)
            label = name
          }
          rule(y + 14)
          break
        case 'flag':
          pdf.rect(m, y, 3, 11).fill(accent)
          x += 9
          break
        case 'number':
          face('bold', 8.2, accent).text(String(count).padStart(2, '0'), m, y + 1, opts)
          x += 24
          face('bold', 9.3, ink)
          break
        case 'stripe':
          pdf.circle(m + 4, y + 6, 3.8).fill(accent)
          x += 15
          break
        case 'double':
          rule(y + 12)
          rule(y + 14, m, accent, 0.3)
          break
        case 'plain':
          label = name
          face('serif', 11.7, accent)
          break
        case 'band':
          pdf
            .save()
            .fillOpacity(0.085)
            .rect(m, y - 2, w, 16)
            .fill(accent)
            .restore()
          x += 6
          dy = 0.2
          break
      }
      pdf.text(label, x, y + dy, opts)
      pdf.y =
        y +
        Math.max(d.style === 'underline' || d.style === 'double' || d.style === 'band' ? 19 : 15, 19 * k)
    }
    if (d.head === 'bar') {
      pdf.rect(m, m, 48, 4).fill(accent)
      gap(10)
    }
    if (d.head === 'panel') {
      pdf
        .save()
        .fillOpacity(0.09)
        .rect(0, 0, pdf.page.width, m + 87)
        .fill(accent)
        .restore()
      pdf.rect(0, 0, pdf.page.width, 5).fill(accent)
    }
    if (d.head === 'inset') pdf.rect(m, m + 4, 5, 52).fill(accent)
    const offset = d.head === 'inset' ? 17 : 0
    const nameFace = r.typeface ? strong : r.template === 'Editorial' || book ? 'serif' : 'bold'
    const nameSize =
      r.template === 'Blueprint'
        ? 20
        : r.template === 'Campus'
          ? 22
          : d.head === 'panel'
            ? 30
            : book
              ? 29
              : 28
    const name = r.name.trim() || 'Your name'
    const length = face(nameFace, nameSize).widthOfString(name)
    line(
      name,
      nameFace,
      Math.max(17, Math.min(nameSize, ((w - offset) * nameSize) / Math.max(length, 1))),
      d.head === 'panel' || d.head === 'bar' ? accent : ink,
      offset,
      center ? 'center' : 'left',
    )
    if (r.role) line(r.role, 'body', center ? 11.2 : 12.4, accent, offset, center ? 'center' : 'left')
    gap(8)
    const parts = r.contact
      .split(/[|\n]/)
      .map((p) => p.trim())
      .filter(Boolean)
    const contactSize = 8.6
    face('body', contactSize, muted)
    const full = parts.reduce((n, p) => n + pdf.widthOfString(p) + 19, -19)
    let x = center && full < w ? m + (w - full) / 2 : m
    for (const [i, p] of parts.entries()) {
      const width = pdf.widthOfString(p)
      if (x + width + (i ? 19 : 0) > m + w && x > m) {
        x = m
        pdf.y += 13
      }
      if (i && x > m) {
        pdf.circle(x + 9.5, pdf.y + 5.2, 1.3).fill(accent)
        x += 19
      }
      const link = /^[^\s@]+@[^\s@]+\.[^\s]+$/.test(p)
        ? 'mailto:' + p
        : /^(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}(?:\/\S*)?$/i.test(p)
          ? /^https?:/i.test(p)
            ? p
            : 'https://' + p
          : undefined
      if (width > w) {
        pdf.text(p, m, pdf.y, { width: w, link })
        x = m
        continue
      }
      pdf.fillColor(muted).text(p, x, pdf.y, { lineBreak: false, link })
      x += width
    }
    if (parts.length) pdf.y += 12
    if (d.head === 'panel') pdf.y = Math.max(pdf.y, m + 85)
    if (d.head === 'line') {
      rule(pdf.y + 5, m, accent, 1.7)
      gap(6)
    }
    const order = r.lead ? [r.lead, ...d.order.filter((s) => s !== r.lead)] : d.order
    const lineHeight = (s: string, indent = 0) =>
      face(body, size).heightOfString(s, { width: w - indent, lineGap: 1.35 * k })
    function bulletLine(bullet: string) {
      const needed = lineHeight(bullet, 13)
      room(Math.min(needed, 100) + 4)
      gap(2.5)
      const start = layout.pages
      pdf.circle(m + 3.2, pdf.y + 6, 1.43).fill(accent)
      line(bullet, body, size, ink, 13)
      if (start !== layout.pages) layout.splits++
    }
    for (const section of order) {
      const value = r[section]
      if (!value) continue
      if (typeof value === 'string') {
        if (!value.trim()) continue
        room(36 + Math.min(110, lineHeight(value)))
        heading(section)
        line(value)
        continue
      }
      const entries = value.filter((e) => Object.values(e).some((s) => s.trim()))
      for (const [i, e] of entries.entries()) {
        const bullets = e.details.split('\n').filter((s) => s.trim())
        const right = face('body', 9).widthOfString(e.dates)
        const left = face(strong, 11.4).widthOfString(e.title)
        const inline = e.title && e.dates && left + right + 15 < w
        const titleHeight = face(strong, 11.4).heightOfString(e.title, { width: w, lineGap: 1.35 * k })
        const startHeight =
          titleHeight +
          (inline || !e.dates ? 0 : lineHeight(e.dates)) +
          (e.subtitle ? lineHeight(e.subtitle) : 0) +
          (bullets.length ? Math.min(100, lineHeight(bullets[0], 13)) + 5 : 0)
        room(startHeight + (i ? 12 : 36))
        if (i) gap(10)
        else heading(section)
        if (inline) {
          const y = pdf.y
          line(e.title, strong, 11.4)
          const nextY = pdf.y
          face('body', 9, muted).text(e.dates, m + w - right, y + 1.5, { lineBreak: false })
          pdf.y = nextY
        } else {
          if (e.title) line(e.title, strong, 11.4)
          if (e.dates) line(e.dates, 'body', 9, muted)
        }
        if (e.subtitle) line(e.subtitle, body, size, accent)
        if (e.link) {
          room(15)
          const label = e.link.replace(/^https?:\/\//i, '')
          face('body', 8.6, accent).text(label, m, pdf.y, { width: w, link: e.link, underline: true })
        }
        for (const b of bullets) bulletLine(b)
      }
    }
    layout.fill.push(fill())
    if (layout.pages > 1 && fill() < 28)
      layout.warnings.push(
        'Only ' + fill() + '% of the last page is used. Try tighter spacing or shorten older entries.',
      )
    if (layout.splits) layout.warnings.push('A long bullet crosses a page break. Consider splitting it.')
    if ([r.projects, r.experience].flat().some((e) => e.details.split('\n').some((b) => b.length > 180)))
      layout.warnings.push(
        'A bullet is longer than 180 characters. Lead with the result and trim context.',
      )
    if (r.summary.trim().split(/\s+/).length > 45)
      layout.warnings.push('The summary exceeds 45 words. Keep the most relevant evidence.')
    if (!r.name.trim() || !r.contact.trim())
      layout.warnings.push('Complete your name and contact details before sharing.')
    if (/[^\u0000-\u024F\u2000-\u206f\u20ac]/u.test(JSON.stringify(r)))
      layout.warnings.push('Check special characters in the PDF. The embedded fonts cover Latin text.')
    pdf.end()
  })
}
