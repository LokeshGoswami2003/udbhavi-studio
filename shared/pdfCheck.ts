import { entryKeys, sectionName, sectionOrder, type Resume } from './resume.ts'

// Ignore line wrapping, tracking and common Unicode ligatures. Preserve
// punctuation that distinguishes technologies, email addresses and dates.
const compact = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u00ad\u200b]/gu, '')
    .replace(/[–—−]/g, '-')
    .replace(/’/g, "'")

export function pdfCheck(r: Resume, pages: string[], warnings: string[] = []) {
  const raw = pages.join('\n')
  const text = compact(raw)
  const found = (value: string) => !!compact(value) && text.includes(compact(value))
  const issues: string[] = []
  const missing = new Set<string>()
  pages.forEach((page, i) => {
    if (!compact(page))
      issues.push('Page ' + (i + 1) + ' has no readable text. Check the preview and export the PDF again.')
  })
  if (raw.includes('\ufffd') || warnings.some((w) => w.startsWith('Missing PDF font glyphs')))
    issues.push('Some characters may be unreadable. Check the symbols and names in the text below.')
  if (!r.name.trim()) issues.push('Add your name above your contact details.')
  else if (!found(r.name)) issues.push('Your full name didn’t come through. Check the header.')
  if (r.role.trim() && !found(r.role)) issues.push('Check the headline under your name.')
  const emails = r.contact.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi) ?? []
  const phones =
    r.contact.match(/\+?\d(?:[\d ().-]{5,}\d)/g)?.filter((p) => p.replace(/\D/g, '').length >= 7) ?? []
  if (!emails.length && !phones.length)
    issues.push('Add a visible email address or phone number so a recruiter can reach you.')
  if (emails.some((mail) => !found(mail))) issues.push('Check the email address in the text below.')
  if (phones.some((p) => !found(p))) issues.push('Check the phone number in the text below.')
  let previous = -1
  for (const key of sectionOrder(r)) {
    const content = r[key]
    if (typeof content === 'string' ? !content.trim() : !content?.length) continue
    const heading = sectionName(r, key)
    const index = text.indexOf(compact(heading), previous + 1)
    if (index < 0) issues.push('Check the heading and reading order for “' + heading + '”.')
    else previous = index
  }
  for (const key of entryKeys(r))
    for (const entry of r[key]!) {
      const label = entry.title || entry.subtitle || sectionName(r, key)
      for (const field of ['title', 'subtitle', 'dates'] as const) {
        const value = entry[field]
        if (value.trim() && !found(value)) missing.add(label + ' · ' + value)
      }
      for (const line of entry.details.split('\n'))
        if (line.trim() && !found(line)) missing.add(label + ' · ' + line.trim())
    }
  for (const line of r.summary.split('\n'))
    if (line.trim() && !found(line)) missing.add('Summary · ' + line)
  for (const line of r.credentials?.split('\n') ?? [])
    if (line.trim() && !found(line)) missing.add(sectionName(r, 'credentials') + ' · ' + line)
  // Check short skill names as whole terms. "C" is not "C++", and SQL is not MySQL.
  const tokens = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .match(/\.?[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*(?:[+#]+)?/gu) ?? []
  const vocabulary = new Set(tokens(raw))
  for (const skill of r.skills.split(/[\n,;|•:]/)) {
    const parts = tokens(skill)
    if (skill.trim() && (parts.length === 1 ? !vocabulary.has(parts[0]) : !found(skill)))
      missing.add('Skills · ' + skill.trim())
  }
  return { issues, missing: [...missing] }
}
