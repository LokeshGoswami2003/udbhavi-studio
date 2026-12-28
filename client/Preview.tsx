import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { loadPdf, renderPreview } from './io.ts'
import { maxDocumentPages, type Resume, type Layout } from '../shared/resume.ts'
import { maxSelectionLength } from '../shared/chat.ts'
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
  MoveHorizontal,
  Scan,
  ChevronUp,
  MessageSquarePlus,
  TriangleAlert,
  Info,
  PanelsTopLeft,
} from 'lucide-react'
type Props = {
  resume: Resume
  expanded: boolean
  expand: () => void
  template: () => void
  design?: () => void
  spacing: () => void
  inspect: () => void
  ready: (pdf: Blob | null, pages: number, layout?: Layout) => void
  quote: (text: string) => void
  comparison?: { original: boolean; toggle: () => void; saved: Resume }
}
type Mode = 'page' | 'width' | number
type Proof = { key: string; blob: Blob; layout: Layout; sheets: HTMLElement[] }

export function Preview({
  resume,
  expanded,
  expand,
  template,
  design,
  spacing,
  ready,
  inspect,
  quote,
  comparison,
}: Props) {
  const pageWidth = resume.paperSize === 'Letter' ? 612 : 595.28
  const ratio = (resume.paperSize === 'Letter' ? 792 : 841.89) / pageWidth
  const zoomUnit = pageWidth / 75
  const area = useRef<HTMLDivElement>(null)
  const [size, resize] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState<Mode>('page')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [pages, setPages] = useState<HTMLElement[]>([])
  // Preview is keyed by project. Keep at most two one-page proofs in this
  // component, never in storage or a shared cache. Each canvas is ~16 MB.
  const recent = useRef<Proof[]>([])
  const [num, setNum] = useState(1)
  const [selected, select] = useState('')
  const [report, reportLayout] = useState<Layout>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const capture = () => {
      const selection = window.getSelection()
      if (
        selection?.anchorNode &&
        area.current?.contains(selection.anchorNode) &&
        selection.focusNode &&
        area.current.contains(selection.focusNode)
      ) {
        select(selection.toString().trim())
      } else {
        select('')
      }
    }
    document.addEventListener('selectionchange', capture)
    return () => document.removeEventListener('selectionchange', capture)
  }, [])
  const saved = comparison?.saved
  useEffect(() => {
    // The overlay is a review aid only. Keep both the canvas and exported bytes unchanged.
    const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    const baseline = saved ? normalize(JSON.stringify(saved)) : ''
    const candidate = normalize(JSON.stringify(resume))
    for (const sheet of pages) {
      for (const node of sheet.querySelectorAll('.selectable span')) {
        const text = normalize(node.textContent ?? '')
        node.classList.toggle(
          'modified',
          !!baseline &&
            text.length >= 6 &&
            candidate.includes(text) &&
            !baseline.includes(text) &&
            !/^(summary|experience|education|projects|skills|awardscertifications)$/.test(text),
        )
      }
    }
  }, [pages, saved, resume])
  const gap = size.h < 700 ? 12 : 18
  const width = Math.max(
    1,
    Math.floor(
      typeof zoom === 'number'
        ? zoomUnit * zoom
        : Math.min(size.w - 2 * gap, zoom === 'page' ? (size.h - 2 * gap - 1) / ratio : Infinity),
    ),
  )
  const scale = Math.round(width / zoomUnit)
  const pitch = width * ratio + gap * 2
  const pinch = useRef<{ span: number; zoom: number } | undefined>(undefined)
  useEffect(() => {
    const el = area.current!
    function move(event: TouchEvent) {
      if (event.touches.length !== 2 || !pinch.current) return
      event.preventDefault()
      const [a, b] = event.touches
      const span = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      setZoom(Math.min(200, Math.max(25, Math.round((pinch.current.zoom * span) / pinch.current.span))))
    }
    el.addEventListener('touchmove', move, { passive: false })
    return () => el.removeEventListener('touchmove', move)
  }, [])
  const jump = (n: number) => {
    if (!area.current) return
    area.current.scrollTop = (n - 1) * pitch
  }
  const previousPitch = useRef(0)
  useEffect(() => {
    const el = area.current!
    const observer = new ResizeObserver(() => {
      if (el.clientWidth) resize({ w: el.clientWidth, h: el.clientHeight })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const el = area.current!
    if (previousPitch.current && size.w) {
      const n = Math.floor((el.scrollTop + gap) / previousPitch.current)
      el.scrollTop =
        zoom === 'page'
          ? Math.min(num - 1, Math.max(n, 0)) * pitch
          : (el.scrollTop * pitch) / previousPitch.current
      el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2)
    }
    if (size.w) previousPitch.current = pitch
  }, [pitch, zoom])
  useEffect(() => {
    const el = area.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoom(Math.max(25, Math.min(200, scale + (e.deltaY < 0 ? 5 : -5))))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [scale])
  useLayoutEffect(() => {
    select('')
    setError('')
    const key = JSON.stringify(resume)
    function show(proof: Proof) {
      const { sheets, layout, blob } = proof
      recent.current =
        sheets.length === 1 ? [proof, ...recent.current.filter((p) => p.key !== key).slice(0, 1)] : []
      setPages(sheets)
      reportLayout(layout)
      setBusy(false)
      ready(blob, sheets.length, layout)
      setNum((n) => Math.min(n, sheets.length))
    }
    const cached = recent.current.find((p) => p.key === key)
    if (cached) {
      show(cached)
      return
    }
    const controller = new AbortController()
    const signal = controller.signal
    ready(null, 0)
    setBusy(true)
    async function render() {
      const { blob, layout } = await renderPreview(resume, signal)
      signal.throwIfAborted()
      const { task, pdf } = await loadPdf(await blob.arrayBuffer())
      try {
        if (pdf.numPages > maxDocumentPages)
          throw new Error(
            'This draft exceeds the ' + maxDocumentPages + '-page preview limit. Shorten it to export.',
          )
        const { TextLayer } = await import('pdfjs-dist')
        const list: HTMLElement[] = []
        for (let i = 1; i <= pdf.numPages; i++) {
          if (signal.aborted) return
          const page = await pdf.getPage(i)
          const viewport = page.getViewport({ scale: pdf.numPages > 3 ? 1.8 : 2.9 })
          const sheet = document.createElement('div')
          const canvas = document.createElement('canvas')
          canvas.width = viewport.width
          canvas.height = viewport.height
          canvas.role = 'img'
          canvas.ariaLabel = 'Résumé page ' + i
          const layer = document.createElement('div')
          layer.className = 'selectable'
          sheet.append(canvas, layer)
          const painting = page.render({ canvas, viewport })
          const cancel = () => painting.cancel()
          signal.addEventListener('abort', cancel, { once: true })
          try {
            await painting.promise
          } finally {
            signal.removeEventListener('abort', cancel)
          }
          signal.throwIfAborted()
          // Only generated PDFs reach this layer. Keep text selectable independently of the raster resolution.
          const text = new TextLayer({
            container: layer,
            viewport: page.getViewport({ scale: 1 }),
            textContentSource: page.streamTextContent(),
          })
          await text.render()
          list.push(sheet)
        }
        if (!signal.aborted) show({ key, blob, layout, sheets: list })
      } finally {
        await task.destroy()
      }
    }
    const timer = setTimeout(
      () =>
        render().catch((e) => {
          if (!signal.aborted) {
            setPages([])
            reportLayout(undefined)
            setBusy(false)
            setError(e.message)
          }
        }),
      120,
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [resume, ready, attempt])
  return (
    <section className="preview" aria-label="Live preview">
      <div className="toolbar">
        {design && (
          <button className="design-action" disabled={busy} title="Preview a new layout with the same words" onClick={design}>
            <PanelsTopLeft /> Try a new layout
          </button>
        )}
        <button className="template" onClick={template} title="Choose template">
          <LayoutTemplate />
          {resume.structure ? 'Custom' : resume.template}
          <ChevronDown size={14} />
        </button>
        <button
          className="icon"
          aria-label="Résumé formatting"
          title="Résumé formatting"
          onClick={spacing}
        >
          <SlidersHorizontal />
        </button>
        <span className="grow" />
        {pages.length > 1 && (
          <div className="pagination">
            <button
              className="icon"
              aria-label="Previous page"
              title="Previous page"
              disabled={num <= 1}
              onClick={() => jump(num - 1)}
            >
              <ChevronUp />
            </button>
            <span>
              {num} / {pages.length}
            </span>
            <button
              className="icon"
              aria-label="Next page"
              title="Next page"
              disabled={num >= pages.length}
              onClick={() => jump(num + 1)}
            >
              <ChevronDown />
            </button>
          </div>
        )}
        <div className="zoom">
          <button
            className="icon"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={scale <= 25}
            onClick={() => setZoom(Math.max(25, scale - 10))}
          >
            <Minus />
          </button>
          <button className="percent" title="Actual size" onClick={() => setZoom(100)}>
            {scale}%
          </button>
          <button
            className="icon"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={scale >= 200}
            onClick={() => setZoom(Math.min(200, scale + 10))}
          >
            <Plus />
          </button>
        </div>
        <button
          className="icon"
          aria-label="Fit page"
          title="Fit page"
          aria-pressed={zoom === 'page'}
          onClick={() => setZoom('page')}
        >
          <Scan />
        </button>
        <button
          className="icon"
          aria-label="Fit to width"
          title="Fit to width"
          aria-pressed={zoom === 'width'}
          onClick={() => setZoom('width')}
        >
          <MoveHorizontal />
        </button>
        <i className="divider" />
        <button
          className="icon expand"
          aria-label={expanded ? 'Close full preview' : 'Full preview'}
          title={expanded ? 'Close full preview' : 'Full preview'}
          onClick={expand}
        >
          {expanded ? <Minimize /> : <Maximize />}
        </button>
      </div>
      {selected && selected.length <= maxSelectionLength && !busy && (
        <div
          className="pdf-selection-bar"
          role="toolbar"
          aria-label="Selected PDF actions"
          onPointerDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="primary-pill"
            onClick={() => {
              quote(selected)
              select('')
              window.getSelection()?.removeAllRanges()
            }}
          >
            <MessageSquarePlus size={14} /> Ask in chat
          </button>
          <button
            type="button"
            onClick={() => {
              select('')
              window.getSelection()?.removeAllRanges()
            }}
          >
            Dismiss
          </button>
        </div>
      )}
      <div
        className="paper-area"
        ref={area}
        aria-busy={busy}
        tabIndex={0}
        aria-label="PDF pages"
        onTouchStart={(event) => {
          if (event.touches.length !== 2) return
          const a = event.touches[0],
            b = event.touches[1]
          pinch.current = {
            span: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
            zoom: scale,
          }
        }}
        onTouchEnd={() => {
          pinch.current = undefined
        }}
        onTouchCancel={() => {
          pinch.current = undefined
        }}
        onPointerDown={() => select('')}
        onKeyDown={(e) => {
          if (zoom === 'page' && ['PageUp', 'PageDown'].includes(e.key)) {
            e.preventDefault()
            jump(Math.min(pages.length, Math.max(1, num + (e.key === 'PageDown' ? 1 : -1))))
          }
        }}
        onScroll={(e) =>
          setNum(
            Math.max(
              1,
              Math.min(
                pages.length,
                1 + Math.floor((e.currentTarget.scrollTop + e.currentTarget.clientHeight / 2) / pitch),
              ),
            ),
          )
        }
      >
        {error && (
          <div role="alert">
            {error} <button onClick={() => retry((n) => n + 1)}>Retry</button>
          </div>
        )}
        <div
          className={comparison && !comparison.original ? 'sheets proposed' : 'sheets'}
          inert={busy}
          style={
            {
              width,
              gap: 2 * gap,
              paddingBlock: gap,
              '--total-scale-factor': width / pageWidth,
              '--page-ratio': 1 / ratio,
            } as React.CSSProperties
          }
        >
          {pages.map((sheet, i) => (
            <div
              className="paper"
              key={i}
              ref={(el) => {
                if (el && el.firstChild !== sheet) el.replaceChildren(sheet)
              }}
            />
          ))}
          {!pages.length && !error && (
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
          title="Spacing &amp; fit"
          onClick={inspect}
        >
          {error || report?.warnings.some(w => w.startsWith('Missing PDF font glyphs'))
            ? <TriangleAlert />
            : report?.warnings.length ? <Info /> : <FileCheck2 />}
          {error
            ? 'Preview unavailable'
            : busy
              ? 'Updating PDF…'
              : pages.length === 1
                ? 'Fits on one page'
                : pages.length + ' pages'}{' '}
          <ChevronDown />
        </button>
        {selected.length > maxSelectionLength ? (
          <span className="quote-limit" role="status">
            Select up to {maxSelectionLength.toLocaleString()} characters
          </span>
        ) : selected && !busy ? (
          <button
            className="quote"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              quote(selected)
              select('')
              window.getSelection()?.removeAllRanges()
            }}
          >
            <MessageSquarePlus />
            Ask about selection
          </button>
        ) : (
          comparison && (
            <button
              className="switch-proof"
              aria-label={
                comparison.original
                  ? 'Showing original PDF. Show revised PDF'
                  : 'Showing revised PDF. Show original PDF'
              }
              onClick={comparison.toggle}
              title="Compare PDFs"
            >
              <span className={comparison.original ? 'current' : ''}>Original</span>
              <span className={comparison.original ? '' : 'current'}>Revised</span>
            </button>
          )
        )}
        {!selected && !comparison && !busy && !error && num < pages.length && (
          <button className="continue-page" onClick={() => jump(num + 1)}>
            Continue to page {num + 1} <ChevronDown />
          </button>
        )}
        <span className="page-info">
          <span>
            {resume.paperSize ?? 'A4'}
            <span className="dot" />
          </span>
          Page {num} of {pages.length || 1}
        </span>
      </div>
    </section>
  )
}
