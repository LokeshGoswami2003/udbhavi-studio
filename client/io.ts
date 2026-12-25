import { unzipSync, strFromU8 } from 'fflate'
import { blank, schema, type Resume } from '../shared/resume.ts'
// Keep the PDF renderer off the initial onboarding path.
export async function loadPdf(data: ArrayBuffer) {
  const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  GlobalWorkerOptions.workerSrc = worker
  const task = getDocument({ data })
  try {
    return { task, pdf: await task.promise }
  } catch (error) {
    await task.destroy()
    throw error
  }
}

export async function api<T>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> {
  const result = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!result.ok) throw new Error((await result.json()).error ?? 'Request failed.')
  return result.json()
}
export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export async function extract(file: File) {
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose a file under 5 MB.')
  if (/\.json$/i.test(file.name)) {
    const parsed = schema.safeParse(JSON.parse(await file.text()))
    if (!parsed.success) throw new Error('Choose a JSON résumé exported by Udbhavi Studio.')
    return { resume: parsed.data, source: '', links: [] as string[] }
  }
  let source = ''
  const links = new Set<string>()
  if (/\.docx$/i.test(file.name)) {
    const doc = 'word/document.xml'
    const rels = 'word/_rels/document.xml.rels'
    let budget = 8000000
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) => {
        if (f.name !== doc && f.name !== rels) return false
        budget -= f.originalSize
        if (budget < 0) throw new Error('Document too large.')
        return true
      },
    })
    const xml = (name: string) =>
      new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml')
    if (files[doc])
      source = Array.from(xml(doc).getElementsByTagNameNS('*', 'p'), (p) =>
        Array.from(p.getElementsByTagNameNS('*', 't'), (n) => n.textContent).join(''),
      ).join('\n')
    if (files[rels])
      for (const el of xml(rels).querySelectorAll('Relationship')) {
        const url = el.getAttribute('Target') || ''
        if (el.getAttribute('Type')?.endsWith('/hyperlink') && /^https?:\/\//i.test(url)) links.add(url)
      }
  } else if (/\.pdf$/i.test(file.name)) {
    const { task, pdf } = await loadPdf(await file.arrayBuffer())
    try {
      if (pdf.numPages > 10) throw new Error('Choose a résumé with at most 10 pages.')
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n)
        const lines: { y: number; parts: { x: number; text: string }[] }[] = []
        for (const item of (await page.getTextContent()).items) {
          if (!('str' in item)) continue
          if (lines.length > 900) throw new Error('Too many lines on one page. Use a simpler file.')
          const y = item.transform[5]
          let line = lines.find((l) => Math.abs(l.y - y) < 3)
          if (!line) {
            line = { y, parts: [] }
            lines.push(line)
          }
          line.parts.push({ x: item.transform[4], text: item.str })
        }
        const left = Math.min(...lines.map((l) => l.parts[0]?.x ?? Infinity))
        let previous: { x: number; y: number; text: string } | undefined
        for (const line of lines.sort((a, b) => b.y - a.y)) {
          const parts = line.parts.sort((a, b) => a.x - b.x).filter((p) => p.text.trim())
          const joiner = parts.some((p) => p.text.includes('@')) ? ' | ' : ' '
          if (!parts.length) continue
          const x = parts[0].x
          const text = parts.map((p) => p.text.trim()).join(joiner)
          const continuation =
            previous &&
            Math.abs(previous.x - x) < 1 &&
            previous.y - line.y < 18 &&
            !/[.!?]$/.test(previous.text) &&
            !/^[-•·]/.test(text) &&
            x > 42 &&
            x < 59 &&
            line.y < 710 &&
            previous.x > left + 8
          source += (continuation ? ' ' : '\n') + text
          previous = { x, y: line.y, text }
        }
        for (const a of await page.getAnnotations())
          if (a.url && /^https?:\/\//i.test(a.url)) links.add(a.url)
      }
    } finally {
      await task.destroy()
    }
  } else if (/\.txt$/i.test(file.name)) source = await file.text()
  else throw new Error('Choose a PDF, DOCX, TXT or Udbhavi JSON file.')
  if (source.trim().length < 10)
    throw new Error('No readable text found. Use a text-based PDF, DOCX or TXT file.')
  if (source.length > 30000) throw new Error('Choose a shorter document.')
  const resume = mapText(source)
  const extra = [...links].filter(
    (link) => !source.includes(link.replace(/^https?:\/\//, '').replace(/\/$/, '')),
  )
  return {
    resume,
    source: source.trim(),
    links: extra.filter((link) => link.length <= 1200).slice(0, 30),
  }
}
export function mapText(source: string): Resume {
  const r = blank()
  const lines = source
    .split(/\r?\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  let key = 'header'
  const groups: Record<string, string[]> = { header: [] }
  for (const s of lines) {
    const h = s
      .toLowerCase()
      .replace(/^(?:[a-z]{1,2} ){2,}[a-z]{1,2}$/g, (m) => m.replaceAll(' ', ''))
      .replace(/[:\s]+$/, '')
      .replace(/^(professional|technical|work|selected|relevant|career) /, '')
    const heading = (
      {
        profile: 'summary',
        objective: 'summary',
        'about me': 'summary',
        summary: 'summary',
        experience: 'experience',
        employment: 'experience',
        projects: 'projects',
        education: 'education',
        skills: 'skills',
        technologies: 'skills',
        'achievements & certifications': 'credentials',
        'awards & certifications': 'credentials',
        'achievements and certifications': 'credentials',
        certifications: 'credentials',
        awards: 'credentials',
        achievements: 'credentials',
        'licenses & certifications': 'credentials',
        internship: 'experience',
        certificates: 'credentials',
        'project experience': 'projects',
        'academic projects': 'projects',
        'personal projects': 'projects',
        'key projects': 'projects',
        'work history': 'experience',
        internships: 'experience',
        'employment history': 'experience',
        'core competencies': 'skills',
      } as Record<string, string>
    )[h]
    if (typeof heading === 'string') {
      key = heading
      groups[key] ??= []
    } else groups[key].push(s)
  }
  const header = groups.header
  r.name = header.shift() ?? ''
  if (header.length && !/@|https?:|www\.|\d{5}/i.test(header[0])) r.role = header.shift()!
  r.contact = header
    .filter((s) => /@|https?:|www\.|linkedin\.|github\.|\d{5}/i.test(s))
    .join(' | ')
    .replace(/\s+•\s+/g, ' | ')
  r.summary = [...header.filter((s) => !r.contact.includes(s)), ...(groups.summary ?? [])].join(' ')
  if (groups.credentials) r.credentials = groups.credentials.join('\n')
  r.skills = groups.skills?.join(' ') ?? ''
  for (const section of ['experience', 'projects', 'education'] as const) {
    const rows = groups[section] ?? []
    for (const row of rows) {
      const dates = row.match(
        /(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* )?(?:19|20)\d{2}\s*[-–—]\s*(?:(?:\w{3,9} )?(?:19|20)\d{2}|present|current)$/i,
      )
      const last = r[section].at(-1)
      const projectStart =
        section === 'projects' &&
        row.length < 145 &&
        !/^[-•●·]/.test(row) &&
        (/\s\|\s/.test(row) ||
          /\(\s*(?:live|link|demo|code|github|source|website|repo|preview)[^)]{0,16}\s*\)/i.test(row) ||
          /[-–—] .{0,24}project$/i.test(row))
      const degree = section === 'education' && /(?:19|20)\d{2}\)?$/.test(row) && !dates
      if (!last || (dates && dates.index! > 0) || projectStart || degree) {
        r[section].push({
          title: row
            .replace(dates?.[0] ?? '', '')
            .replace(/^[•●·]\s*/, '')
            .trim(),
          dates: dates?.[0] ?? '',
          subtitle: '',
          details: '',
        })
      } else if (dates && !last.dates) last.dates = row
      else if (!last.subtitle && !last.details && !/^[-•●·]/.test(row) && row.length < 65)
        last.subtitle = row
      else
        last.details = (last.details + (last.details ? '\n' : '') + row.replace(/^[-•●·]\s*/, '')).trim()
    }
  }
  return r
}
