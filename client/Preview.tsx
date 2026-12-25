import { useEffect, useRef, useState } from 'react'
import { loadPdf } from './io.ts'
import type { Resume, Layout } from '../shared/resume.ts'
import {
  Minus,
  Plus,
  Maximize,
  Minimize,
  LayoutTemplate,
  ChevronDown,
  SlidersHorizontal,
  FileCheck2,
  LoaderCircle,
} from 'lucide-react'
type Props = {
  resume: Resume
  expanded: boolean
  expand: () => void
  template: () => void
  spacing: () => void
  inspect: () => void
  ready: (pdf: Blob | null, pages: number, layout?: Layout) => void
}
export function Preview({ resume, expanded, expand, template, spacing, ready, inspect }: Props) {
  const area = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [zoom, setZoom] = useState<number>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [pages, setPages] = useState<HTMLCanvasElement[]>([])
  const [num, setNum] = useState(1)
  const fit = Math.max(30, Math.min(100, Math.floor(((width - (width > 600 ? 100 : 28)) / 794) * 100)))
  const scale = zoom ?? fit
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(entry.contentRect.width)
    })
    observer.observe(area.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    ready(null, 0)
    setBusy(true)
    setError('')
    async function render() {
      const response = await fetch('/api/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(resume),
        signal,
      })
      if (!response.ok) throw new Error('Check your résumé length and try again.')
      const blob = await response.blob()
      const { task, pdf } = await loadPdf(await blob.arrayBuffer())
      try {
        if (pdf.numPages > 12)
          throw new Error('This draft exceeds the 12-page preview limit. Shorten it to export.')
        const list = []
        for (let i = 1; i <= pdf.numPages; i++) {
          if (signal.aborted) return
          const page = await pdf.getPage(i)
          const viewport = page.getViewport({ scale: pdf.numPages > 3 ? 1.8 : 2.7 })
          const canvas = document.createElement('canvas')
          canvas.width = viewport.width
          canvas.height = viewport.height
          canvas.role = 'img'
          canvas.ariaLabel = 'Résumé page ' + i
          await page.render({ canvas, viewport }).promise
          list.push(canvas)
        }
        if (!signal.aborted) {
          setPages(list)
          setBusy(false)
          ready(
            blob,
            list.length,
            JSON.parse(decodeURIComponent(response.headers.get('X-Studio-Layout')!)),
          )
          setNum((n) => Math.min(n, list.length))
        }
      } finally {
        await task.destroy()
      }
    }
    const timer = setTimeout(
      () =>
        render().catch((e) => {
          if (!signal.aborted) {
            setBusy(false)
            setError(e.message)
          }
        }),
      180,
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [resume, ready])
  return (
    <section className="preview" aria-label="Live preview">
      <div className="toolbar">
        <button className="template" onClick={template}>
          <LayoutTemplate />
          {resume.template}
          <ChevronDown size={14} />
        </button>
        <button className="icon" title="Page spacing" onClick={spacing}>
          <SlidersHorizontal />
        </button>
        <span className="grow" />
        <div className="zoom">
          <button
            className="icon"
            title="Zoom out"
            disabled={scale <= 30}
            onClick={() => setZoom(Math.max(30, scale - 10))}
          >
            <Minus />
          </button>
          <button className="percent" title="Fit to width" onClick={() => setZoom(undefined)}>
            {scale}%
          </button>
          <button
            className="icon"
            title="Zoom in"
            disabled={scale >= 160}
            onClick={() => setZoom(Math.min(160, scale + 10))}
          >
            <Plus />
          </button>
        </div>
        <i className="divider" />
        <button
          className="icon expand"
          title={expanded ? 'Close full preview' : 'Full preview'}
          onClick={expand}
        >
          {expanded ? <Minimize /> : <Maximize />}
        </button>
      </div>
      <div
        className="paper-area"
        ref={area}
        onScroll={(e) =>
          setNum(
            Math.max(
              1,
              Math.min(
                pages.length,
                1 +
                  Math.floor(
                    (e.currentTarget.scrollTop + e.currentTarget.clientHeight * 0.45) /
                      (11.23 * scale + 24),
                  ),
              ),
            ),
          )
        }
      >
        {error && <div role="alert">{error}</div>}
        <div className="sheets" style={{ width: 7.94 * scale }}>
          {pages.map((canvas, i) => (
            <div
              className="paper"
              key={i}
              ref={(el) => {
                if (el && el.firstChild !== canvas) el.replaceChildren(canvas)
              }}
            />
          ))}
          {!pages.length && (
            <div className="paper loading">
              <LoaderCircle className="spin" />
            </div>
          )}
        </div>
      </div>
      <div className="status">
        <button
          className="layout-link"
          disabled={busy || !!error}
          title="Layout review"
          onClick={inspect}
        >
          <FileCheck2 />
          {error
            ? 'Preview unavailable'
            : busy
              ? 'Rendering…'
              : pages.length === 1
                ? 'Fits on one page'
                : pages.length + ' pages'}{' '}
          <ChevronDown />
        </button>
        <span>
          A4
          <span className="dot" />
          Page {num} of {pages.length || 1}
        </span>
      </div>
    </section>
  )
}
