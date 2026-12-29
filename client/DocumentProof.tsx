import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react'
import { schema, sectionOrder, sectionName, type Layout, type Resume } from '../shared/resume.ts'
import { loadPdf, renderPreview } from './io.ts'

export function PaperSkeleton() {
  return <div className="paper-skeleton" aria-hidden="true">
    <b /><i />
    {[3, 6, 4].map(count => <div key={count}>
      <b />{Array.from({length: count}, (_, i) => <i key={i} />)}
    </div>)}
  </div>
}

// A legible, local review before any server-rendered preview. Preserve the
// actual order, section names and paragraphs so misplaced text is easy to spot.
export function ReadingView({ resume }: { resume: Resume }) {
  return <article className="reading-view" aria-label="Résumé text">
    <h3>{resume.name.trim() || 'Résumé draft'}</h3>
    <strong>{resume.role}</strong>
    {resume.contact && <p>{resume.contact}</p>}
    {sectionOrder(resume).map(key => {
      const value = resume[key]
      if (!value?.length) return null
      return <section key={key}>
        <h4>{sectionName(resume, key)}</h4>
        {typeof value === 'string' ? <p>{value}</p> : value.map((row, i) => (
          <div key={i}>
            <strong>{row.title}</strong>
            <p>{[row.subtitle, row.dates].filter(Boolean).join(' · ')}</p>
            {row.details && <p>{row.details}</p>}
            {[row.link, ...(row.extraLinks ?? [])].filter(Boolean).map(url => <p key={url}>{url}</p>)}
          </div>
        ))}
      </section>
    })}
  </article>
}

type Proof = { canvas: HTMLCanvasElement; layout: Layout; template: Resume['template']; page: number }

// Both template selection and the pre-save review use the same PDF endpoint
// as Export. Only mount this with an approved document, never on file selection.
export function useProof(resume?: Resume, pageNumber = 1) {
  const [proof, setProof] = useState<Proof>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [retry, attempt] = useState(0)
  const cache = useRef<{ resume: Resume; blob: Blob; layout: Layout } | null>(null)
  useEffect(() => {
    if (!resume) {
      cache.current = null
      setProof(undefined)
      setLoading(false)
      setError('')
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const documentData = resume
    setError('')
    if (!schema.safeParse(documentData).success) {
      setError('Check field lengths, section names and reference links to resume the PDF preview.')
      setLoading(false)
      return
    }
    setLoading(true)
    async function render() {
      // Page navigation reuses the approved bytes and never resubmits fields.
      const cached = cache.current
      const { blob, layout } =
        cached?.resume === documentData ? cached : await renderPreview(documentData, signal)
      if (signal.aborted) return
      cache.current = { resume: documentData, blob, layout }
      const { task, pdf } = await loadPdf(await blob.arrayBuffer())
      try {
        if (signal.aborted) return
        const num = Math.min(pdf.numPages, pageNumber)
        const page = await pdf.getPage(num)
        const viewport = page.getViewport({ scale: 1.8 })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        canvas.role = 'img'
        canvas.ariaLabel = (documentData.structure ? 'Custom' : documentData.template) + ' draft page ' + num
        await page.render({ canvas, viewport }).promise
        if (!signal.aborted) {
          setProof({ canvas, layout, template: documentData.template, page: num })
          setLoading(false)
        }
      } finally {
        await task.destroy()
      }
    }
    const timer = setTimeout(
      () =>
        render().catch((err) => {
          if (!signal.aborted) {
            cache.current = null
            setError(
              err instanceof Error && err.message.startsWith('Preview is busy')
                ? err.message
                : 'We couldn’t show the preview. Check your details or try again.',
            )
            setLoading(false)
          }
        }),
      cache.current?.resume === documentData ? 0 : 200,
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [resume, pageNumber, retry])
  return { proof, error, loading, retry: () => attempt((n) => n + 1) }
}

export function DraftPreview({ resume }: { resume: Resume }) {
  const [num, setNum] = useState(1)
  const [large, zoom] = useState(false)
  const { proof, loading, error, retry } = useProof(resume, num)
  const holder = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!proof) return
    if (proof.page !== num && !loading) setNum(proof.page)
  }, [proof, loading])
  useEffect(() => {
    holder.current?.parentElement?.scrollTo(0, 0)
  }, [proof?.page, large])
  useEffect(() => {
    if (holder.current && proof && !error) holder.current.replaceChildren(proof.canvas)
  }, [proof, error])
  const pages = proof?.layout.pages ?? 1
  const current = proof?.page ?? 1
  if (error)
    return (
      <div className="draft-error">
        <p>{error}</p>
        <button className="outline" onClick={retry}>
          Retry preview
        </button>
      </div>
    )
  return (
    <>
      <div className="draft-pdf-bar">
        <small role="status">
          {loading || !proof
            ? 'Updating PDF…'
            : pages === 1
              ? 'One page'
              : 'Page ' + current + ' of ' + pages}
        </small>
        <span className="grow" />
        {pages > 1 && (
          <>
            <button
              className="icon"
              aria-label="Previous draft page"
              title="Previous draft page"
              onClick={() => setNum(current - 1)}
              disabled={loading || current === 1}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon"
              aria-label="Next draft page"
              title="Next draft page"
              onClick={() => setNum(current + 1)}
              disabled={loading || current === pages}
            >
              <ChevronRight />
            </button>
          </>
        )}
        <button
          aria-label={large ? 'Fit draft page' : 'Enlarge draft page'}
          title={large ? 'Fit draft page' : 'Enlarge draft page'}
          className="icon"
          onClick={() => zoom(!large)}
        >
          {large ? <ZoomOut /> : <ZoomIn />}
        </button>
      </div>
      <div aria-busy={loading || !proof} className={'draft-paper' + (large ? ' large' : '')}>
        {proof ? <div ref={holder} /> : <div className="draft-placeholder"><PaperSkeleton /></div>}
      </div>
    </>
  )
}
