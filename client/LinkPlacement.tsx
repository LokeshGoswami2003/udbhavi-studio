import { certificateLines, entryKeys, sectionName, type Resume } from '../shared/resume.ts'
import { contactItems } from '../shared/contact.ts'

type Props = { resume: Resume; url: string; onChange: (resume: Resume) => void }

export function LinkPlacement({ resume: r, url, onChange }: Props) {
  const contact = contactItems(r.contact)
  const entries = entryKeys(r).flatMap((section) =>
    r[section]!.map((entry, index) => ({
      section,
      index,
      entry,
      id: section + '.' + index,
      selected: entry.link === url || entry.extraLinks?.includes(url),
    })),
  )
  const certificates = certificateLines(r.credentials)
  const selectedCertificate = r.credentialLinks?.find((link) => link.url === url)
  const selected = contact.includes(url)
    ? 'contact'
    : selectedCertificate
      ? 'certificate.' + certificates.indexOf(selectedCertificate.text)
      : (entries.find((e) => e.selected)?.id ?? 'omit')
  function move(to: string) {
    const next = structuredClone(r)
    if (contact.includes(url) || to === 'contact') {
      next.contact = [...contact.filter((s) => s !== url), ...(to === 'contact' ? [url] : [])].join(
        ' | ',
      )
    }
    if (selectedCertificate)
      next.credentialLinks = next.credentialLinks?.filter((link) => link.url !== url)
    if (to.startsWith('certificate.')) {
      const text = certificates[Number(to.split('.')[1])]
      if (text) (next.credentialLinks ??= []).push({ text, url })
    }
    for (const row of entries) {
      if (!row.selected && to !== row.id) continue
      const entry = next[row.section]![row.index]
      const targets = [entry.link, ...(entry.extraLinks ?? [])].filter(
        (v): v is string => !!v && v !== url,
      )
      if (row.id === to) targets.push(url)
      entry.link = targets[0] ?? ''
      entry.extraLinks = targets.slice(1)
    }
    onChange(next)
  }
  return (
    <label>
      {url}
      <select aria-label={'Place ' + url} value={selected} onChange={(e) => move(e.target.value)}>
        <option value="omit">Leave out</option>
        <option
          value="contact"
          disabled={r.contact.length + url.length + 3 > 500 && !contact.includes(url)}
        >
          Contact line
        </option>
        {entries.map(({ entry, section, index, id, selected }) => (
          <option
            key={id}
            value={id}
            disabled={!selected && !!entry.link && entry.extraLinks?.length === 5}
          >
            {sectionName(r, section)} · {entry.title || 'Entry ' + (index + 1)}
          </option>
        ))}
        {certificates.map((text, i) => {
          const existing = r.credentialLinks?.find((l) => l.text === text)
          return (
            <option
              key={text}
              value={'certificate.' + i}
              disabled={
                (!!existing && existing.url !== url) ||
                (!selectedCertificate && (r.credentialLinks?.length ?? 0) >= 20)
              }
            >
              Certificate · {text.slice(0, 64)}
            </option>
          )
        })}
        {selected === 'certificate.-1' && (
          <option value="certificate.-1">Choose a matching certificate</option>
        )}
      </select>
    </label>
  )
}
