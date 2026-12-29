import { strToU8, zipSync } from 'fflate'
import { contactItems, linkCaption, contactURL } from '../shared/contact.ts'
import {
  certificateLines,
  entryKeys,
  sectionName,
  sectionOrder,
  type Resume,
} from '../shared/resume.ts'

const xmlEsc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

const cleanBullet = (s: string) => s.trim().replace(/^[•●▪◦\-–]\s+/, '')

type Rel = { id: string; target: string }

/**
 * Generates a clean, ATS-friendly, single-column Microsoft Word (.docx) file
 * directly in the browser using the already-installed `fflate` zip utility.
 * No extra dependencies or server calls required.
 */
export function buildDocx(resume: Resume): Blob {
  const rels: Rel[] = []
  const addLink = (url: string) => {
    const id = 'rId' + (rels.length + 2) // rId1 reserved for styles.xml
    rels.push({ id, target: url })
    return id
  }

  const run = (text: string, opts: { bold?: boolean; italic?: boolean; size?: number; color?: string } = {}) => {
    const props = [
      opts.bold && '<w:b/>',
      opts.italic && '<w:i/>',
      opts.color && `<w:color w:val="${opts.color}"/>`,
      opts.size && `<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`,
    ]
      .filter(Boolean)
      .join('')
    return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`
  }

  const hyperlink = (url: string, label: string, size = 19) => {
    const rId = addLink(url)
    return `<w:hyperlink r:id="${rId}"><w:r><w:rPr><w:color w:val="165944"/><w:u w:val="single"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(label)}</w:t></w:r></w:hyperlink>`
  }

  const para = (inner: string, opts: { keepNext?: boolean; spaceBefore?: number; spaceAfter?: number; borderBottom?: boolean; indentLeft?: number; hanging?: number } = {}) => {
    const pPr: string[] = ['<w:keepLines/>']
    if (opts.keepNext) pPr.unshift('<w:keepNext/>')
    if (opts.spaceBefore || opts.spaceAfter !== undefined) {
      pPr.push(`<w:spacing w:before="${opts.spaceBefore ?? 0}" w:after="${opts.spaceAfter ?? 60}"/>`)
    }
    if (opts.borderBottom) {
      pPr.push('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="2C3835"/></w:pBdr>')
    }
    if (opts.indentLeft || opts.hanging) {
      pPr.push(`<w:ind w:left="${opts.indentLeft ?? 0}"${opts.hanging ? ` w:hanging="${opts.hanging}"` : ''}/>`)
    }
    return `<w:p>${pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''}${inner}</w:p>`
  }

  const heading = (title: string) =>
    para(run(title.toUpperCase(), { bold: true, size: 20, color: '165944' }), {
      keepNext: true,
      spaceBefore: 110,
      spaceAfter: 30,
      borderBottom: true,
    })

  const parts: string[] = []

  // Header
  if (resume.name.trim()) {
    parts.push(para(run(resume.name.trim(), { bold: true, size: 36, color: '1E2725' }), { spaceAfter: 20 }))
  }
  if (resume.role.trim()) {
    parts.push(para(run(resume.role.trim(), { size: 22, color: '4E5D58' }), { spaceAfter: 40 }))
  }
  const contacts = contactItems(resume.contact)
  if (contacts.length) {
    const contactRuns = contacts.flatMap((item, i) => {
      const sep = i ? [run('  |  ', { size: 18, color: '7A8884' })] : []
      const url = contactURL(item)
      if (url) {
        const label = !url.startsWith('http') ? item : resume.linkStyle === 'URLs'
          ? url.replace(/^https?:\/\/(?:www\.)?/i, '') : linkCaption(url, true)
        return [...sep, hyperlink(url, label, 18)]
      }
      return [...sep, run(item, { size: 18, color: '3D4B47' })]
    })
    parts.push(para(contactRuns.join(''), { spaceAfter: 100 }))
  }

  const entriesSet = new Set<string>(entryKeys(resume))
  for (const key of sectionOrder(resume)) {
    if (key === 'summary') {
      if (!resume.summary.trim()) continue
      parts.push(heading(sectionName(resume, key)))
      for (const line of resume.summary.split('\n').map((s) => s.trim()).filter(Boolean)) {
        parts.push(para(run(line, { size: 20 }), { spaceAfter: 60 }))
      }
      continue
    }
    if (key === 'skills') {
      if (!resume.skills.trim()) continue
      parts.push(heading(sectionName(resume, key)))
      for (const line of resume.skills.split('\n').map((s) => s.trim()).filter(Boolean)) {
        const colon = line.indexOf(':')
        if (colon > 0 && colon < 32) {
          parts.push(
            para(
              run(line.slice(0, colon + 1) + ' ', { bold: true, size: 20 }) +
                run(line.slice(colon + 1).trim(), { size: 20 }),
              { spaceAfter: 40 },
            ),
          )
        } else {
          parts.push(para(run(line, { size: 20 }), { spaceAfter: 40 }))
        }
      }
      continue
    }
    if (key === 'credentials') {
      const creds = certificateLines(resume.credentials ?? '')
      if (!creds.length) continue
      parts.push(heading(sectionName(resume, key)))
      for (const line of creds) {
        const matched = resume.credentialLinks?.find((cl) => cl.text === line)
        parts.push(
          para(
            run('•  ', { size: 20, color: '4E5D58' }) +
              (matched ? hyperlink(matched.url, line, 20) : run(line, { size: 20 })),
            { spaceAfter: 40, indentLeft: 260, hanging: 180 },
          ),
        )
      }
      continue
    }
    if (!entriesSet.has(key)) continue
    const items = resume[key as keyof Resume]
    if (!Array.isArray(items) || !items.length) continue
    parts.push(heading(sectionName(resume, key)))
    for (const entry of items) {
      const row = entry as {
        title: string
        subtitle: string
        dates: string
        details: string
        link?: string
        extraLinks?: string[]
      }
      const topRuns: string[] = []
      if (row.title.trim()) topRuns.push(run(row.title.trim(), { bold: true, size: 21 }))
      if (row.dates.trim()) topRuns.push(run((topRuns.length ? '  ·  ' : '') + row.dates.trim(), { size: 19, color: '566662' }))
      if (topRuns.length) parts.push(para(topRuns.join(''), { spaceBefore: 42, spaceAfter: 10, keepNext: !!(row.subtitle || row.link || row.details) }))
      if (row.subtitle.trim()) {
        parts.push(para(run(row.subtitle.trim(), { italic: true, size: 19, color: '4A5A56' }), { spaceAfter: 16, keepNext: !!(row.link || row.details) }))
      }
      const urls = [row.link, ...(row.extraLinks ?? [])].filter((u): u is string => !!u && /^https?:\/\//i.test(u))
      if (urls.length) {
        const linkRuns = urls.flatMap((u, idx) => [
          ...(idx ? [run('  ·  ', { size: 18, color: '7A8884' })] : []),
          hyperlink(u, linkCaption(u, resume.linkStyle === 'URLs'), 18),
        ])
        parts.push(para(linkRuns.join(''), { spaceAfter: 16, keepNext: !!row.details }))
      }
      const bullets = row.details.split('\n').map(cleanBullet).filter(Boolean)
      for (const b of bullets) {
        parts.push(
          para(run('•  ', { size: 20, color: '4E5D58' }) + run(b, { size: 20 }), {
            spaceAfter: 20,
            indentLeft: 260,
            hanging: 180,
          }),
        )
      }
    }
  }

  const pageDims =
    resume.paperSize === 'Letter'
      ? '<w:pgSz w:w="12240" w:h="15840"/>'
      : '<w:pgSz w:w="11906" w:h="16838"/>'

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${parts.join('\n    ')}
    <w:sectPr>
      ${pageDims}
      <w:pgMar w:top="680" w:right="720" w:bottom="680" w:left="720" w:header="360" w:footer="360" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:color w:val="1E2725"/>
        <w:sz w:val="20"/>
        <w:szCs w:val="20"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
</w:styles>`

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${rels
    .map(
      (r) =>
        `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEsc(r.target)}" TargetMode="External"/>`,
    )
    .join('\n  ')}
</Relationships>`

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

  const zipped = zipSync({
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'word/document.xml': strToU8(documentXml),
    'word/styles.xml': strToU8(stylesXml),
    'word/_rels/document.xml.rels': strToU8(docRelsXml),
  })
  return new Blob([zipped.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}
