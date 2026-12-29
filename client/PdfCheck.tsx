import { useEffect, useState } from 'react'
import { loadPdf } from './io.ts'
import { pdfCheck } from '../shared/pdfCheck.ts'
import { entryKeys, type Resume } from '../shared/resume.ts'
import { contactItems, contactURL, linkKey, safeLink } from '../shared/contact.ts'

export const pdfCheckTitle = 'Check text & order'

async function readPages(blob: Blob, signal: AbortSignal) {
  const { pdf, task } = await loadPdf(await blob.arrayBuffer())
  try {
    const pages: string[] = []
    const links = new Set<string>()
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted()
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      for (const link of await page.getAnnotations()) {
        const target = link.url ?? link.unsafeUrl
        if (link.subtype === 'Link' && target && (safeLink(target) || /^(?:mailto|tel):/i.test(target))) links.add(linkKey(target))
      }
      pages.push(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join(''))
    }
    return { pages, links }
  } finally {
    await task.destroy()
  }
}

export function PdfCheck({
  blob,
  resume,
  warnings,
  variant,
}: {
  blob: Blob
  resume: Resume
  warnings: string[]
  variant: string
}) {
  const [result, set] = useState<{ blob: Blob; pages?: string[]; links?: Set<string> }>()
  useEffect(() => {
    const controller = new AbortController()
    readPages(blob, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) set({ blob, ...data })
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ blob })
      })
    return () => controller.abort()
  }, [blob])
  if (result?.blob !== blob) return <p role="status">Reading the PDF text…</p>
  if (!result.pages) return <p role="alert">Couldn’t read this PDF. Reopen the check to try again.</p>
  const { issues, missing } = pdfCheck(resume, result.pages, warnings)
  const expected = new Set([
    ...contactItems(resume.contact).map(contactURL),
    ...entryKeys(resume).flatMap(k => resume[k]!.flatMap(row => [row.link, ...(row.extraLinks ?? [])])),
    ...(resume.credentialLinks ?? []).map(ref => ref.url),
  ].filter((s): s is string => !!s && (safeLink(s) || /^(?:mailto|tel):/i.test(s))).map(linkKey))
  const matched = [...expected].filter(link => result.links?.has(link)).length
  if (matched < expected.size) issues.push('Some links are missing from the PDF. Check the contact line and linked entries.')
  return (
    <section className="pdf-check">
      <small>{variant} · Checked in this browser</small>
      <h3 role="status">
        {issues.length || missing.length ? 'Review before sending' : 'Key details came through'}
      </h3>
      {!issues.length && !missing.length && <p>Your name, contact information and section order are readable in the PDF.</p>}
      {expected.size > 0 && <p>{matched} of {expected.size} links matched the saved addresses. We haven’t opened the sites.</p>}
      {issues.length > 0 && (
        <ul>
          {issues.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      {missing.length > 0 && (
        <details open>
          <summary>Text to double-check ({missing.length})</summary>
          <p>These lines look different in the PDF. Check for missing words or formatting changes.</p>
          <ul>
            {missing.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </details>
      )}
      <p>
        We check whether your details appear in the PDF text and your sections are in order.
        Employers’ hiring software may read your file differently.
      </p>
      <details>
        <summary>See the text we could read</summary>
        {result.pages.map((s, i) => (
          <div key={i}>
            <strong>Page {i + 1}</strong>
            <pre>{s}</pre>
          </div>
        ))}
      </details>
    </section>
  )
}
