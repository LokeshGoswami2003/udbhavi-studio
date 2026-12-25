import PDFDocument from 'pdfkit'
import { createRequire } from 'node:module'
import { sections, labels, type Resume } from '../shared/resume.ts'
const resolve = createRequire(import.meta.url).resolve
const fonts = {
  body: resolve('@fontsource/inter/files/inter-latin-400-normal.woff'),
  bold: resolve('@fontsource/inter/files/inter-latin-600-normal.woff'),
  serif: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-600-normal.woff'),
  book: resolve('@fontsource/source-serif-4/files/source-serif-4-latin-400-normal.woff'),
}

export function renderPDF(r: Resume): Promise<Buffer> {
  return new Promise((done, fail) => {
    const m = r.compact ? 32 : 44
    const pdf = new PDFDocument({
      size: 'A4',
      margin: m,
      info: { Title: r.name + ' – Resume', Creator: 'Udbhavi Studio' },
    })
    const chunks: Buffer[] = []
    pdf
      .on('data', (data) => chunks.push(data))
      .on('end', () => done(Buffer.concat(chunks)))
      .on('error', fail)
    for (const [key, path] of Object.entries(fonts)) pdf.registerFont(key, path)
    const w = pdf.page.width - 2 * m
    const modern = r.template === 'Modern',
      classic = r.template === 'Classic'
    const accent = classic ? '#242426' : modern ? '#234C84' : '#1F5B4D'
    const ink = '#182423',
      muted = '#485451',
      k = r.compact ? 0.69 : classic ? 0.87 : 1
    const body = classic ? 'book' : 'body',
      strong = classic ? 'serif' : 'bold',
      size = (classic ? 10.3 : 10) - (r.compact ? 0.5 : 0)
    function room(height: number) {
      if (pdf.y + height > pdf.page.height - m) pdf.addPage()
    }
    function space(n: number) {
      pdf.y += k * n
    }
    function face(font: string, pt: number, color = ink) {
      return pdf.font(font).fontSize(pt).fillColor(color)
    }
    function line(text: string, font = body, pt = size, color = ink, offset = 0) {
      face(font, pt, color).text(text, m + offset, pdf.y, {
        width: w - offset,
        lineGap: 1.35 * k,
        align: classic && pt > 12 ? 'center' : 'left',
      })
    }
    function heading(text: string) {
      room(text === 'Skills' || text === 'Summary' ? 57 : 85)
      space(15)
      const y = pdf.y
      const opts = { characterSpacing: 0.6, lineBreak: false }
      face('bold', 9.3, accent)
      const start = m + pdf.widthOfString(text.toUpperCase(), opts) + 11
      pdf.text(text.toUpperCase(), m, y, opts)
      pdf
        .moveTo(start, y + 6)
        .lineTo(m + w, y + 6)
        .strokeColor('#a9bbb6')
        .lineWidth(0.62)
        .stroke()
      pdf.y = y + 19 * k
    }
    if (modern) {
      pdf.rect(m, m, 45, 4).fill(accent)
      space(10)
    }
    line(r.name || 'Your name', modern ? 'bold' : 'serif', modern ? 28 : 32, modern ? accent : ink)
    if (r.role) line(r.role, 'body', 13, accent)
    space(8)
    const parts = r.contact
      .split(/[|\n]/)
      .map((p) => p.trim())
      .filter(Boolean)
    const contactSize = 8.6
    face('body', contactSize, muted)
    const full = parts.reduce((n, p) => n + pdf.widthOfString(p) + 19, -19)
    let x = classic && full < w ? m + (w - full) / 2 : m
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
        line(p, 'body', contactSize, muted)
        x = m
        continue
      }
      pdf.fillColor(muted).text(p, x, pdf.y, { lineBreak: false, link })
      x += width
    }
    if (parts.length) pdf.y += 12
    if (r.summary) {
      heading('Summary')
      line(r.summary)
    }
    for (const section of sections) {
      const entries = r[section].filter((e) => Object.values(e).some((s) => s.trim()))
      if (!entries.length) continue
      heading(labels[section])
      for (const [i, e] of entries.entries()) {
        if (i) {
          room(66)
          space(10)
        }
        const y = pdf.y
        const right = face('body', 9).widthOfString(e.dates)
        const left = face(strong, 11.4).widthOfString(e.title)
        if (e.dates && left + right + 15 < w) {
          face('body', 9, muted).text(e.dates, m + w - right, y + 1.5, { lineBreak: false })
          pdf.y = y
          line(e.title || 'Untitled', strong, 11.4)
        } else {
          if (e.title) line(e.title, strong, 11.4)
          if (e.dates) line(e.dates, 'body', 9, muted)
        }
        if (e.subtitle) line(e.subtitle, body, size, accent)
        for (const bullet of e.details.split('\n').filter((b) => b.trim())) {
          space(2.5)
          room(16)
          pdf.circle(m + 3.2, pdf.y + 6, 1.43).fill(accent)
          line(bullet, body, size, ink, 13)
        }
      }
    }
    if (r.skills) {
      heading('Skills')
      line(r.skills)
    }
    pdf.end()
  })
}
