import { useEffect, useState } from 'react'
import { loadPdf } from './io.ts'
import { pdfCheck } from '../shared/pdfCheck.ts'
import type { Resume } from '../shared/resume.ts'

export const pdfCheckTitle = 'Check text & order'

async function readPages(blob: Blob, signal: AbortSignal) {
  const { pdf, task } = await loadPdf(await blob.arrayBuffer())
  try {
    const pages: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted()
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      pages.push(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join(''))
    }
    return pages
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
  const [result, set] = useState<{ blob: Blob; pages?: string[] }>()
  useEffect(() => {
    const controller = new AbortController()
    readPages(blob, controller.signal)
      .then((pages) => {
        if (!controller.signal.aborted) set({ blob, pages })
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ blob })
      })
    return () => controller.abort()
  }, [blob])
  if (result?.blob !== blob) return <p role="status">Reading the PDF text…</p>
  if (!result.pages) return <p role="alert">Couldn’t read this PDF. Reopen the check to try again.</p>
  const { issues, missing } = pdfCheck(resume, result.pages, warnings)
  return (
    <section className="pdf-check">
      <small>{variant} · Checked in this browser</small>
      <h3 role="status">
        {issues.length || missing.length ? 'Review before sending' : 'Key details came through'}
      </h3>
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
