import { preferences } from './storage.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PaperSkeleton } from './DocumentProof.tsx'
import { textTargets, type Target } from './pdfText.ts'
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
  X,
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
  capture?: (canvas: HTMLCanvasElement) => void
  designVisible: (visible: boolean) => void
  spacing: () => void
  inspect: () => void
  ready: (pdf: Blob | null, pages: number, layout?: Layout) => void
  quote: (text: string) => void
  shorten?: (text: string) => void
  edit?: (target: Target) => void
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
  designVisible,
  capture,
  spacing,
  ready,
  inspect,
  quote,
  edit,
  shorten,
  comparison,
}: Props) {
  const pageWidth = resume.paperSize === 'Letter' ? 612 : 595.28
  const ratio = (resume.paperSize === 'Letter' ? 792 : 841.89) / pageWidth
  const zoomUnit = pageWidth / 75
  const area = useRef<HTMLDivElement>(null)
  const [size, resize] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState<Mode>(() => {
    const saved = preferences.getItem('studio:zoom')
    return saved === 'width' ? 'width' : Number(saved) >= 25 && Number(saved) <= 200 ? Number(saved) : 'page'
  })
  useEffect(() => { preferences.setItem('studio:zoom', String(zoom)) }, [zoom])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [pages, setPages] = useState<HTMLElement[]>([])
  // Preview is keyed by project. Keep at most two one-page proofs in this
  // component, never in storage or a shared cache. Each canvas is ~16 MB.
  const capturePage = useRef(capture)
  useLayoutEffect(() => { capturePage.current = capture }, [capture])
  const recent = useRef<Proof[]>([])
  const [num, setNum] = useState(1)
  const [selected, select] = useState('')
  const [clicked, setClicked] = useState<Target>()
  const targets = useRef(new WeakMap<Element, Target>())
  const [dockBelow, setDockBelow] = useState(false)
  function dismiss() {
    setClicked(undefined)
    select('')
    window.getSelection()?.removeAllRanges()
  }
  const text = clicked?.text ?? selected
  const canShow = size.w > 0 && size.h > 0
  const find = useMemo(() => !busy && canShow ? textTargets(resume) : undefined, [resume, busy, canShow])
  const currentTarget = clicked ?? (selected ? find?.(selected) : undefined)
  function act(fn: (text: string) => void) {
    fn(text)
    dismiss()
  }
  function placeBar(top: number) {
    const bounds = area.current?.getBoundingClientRect()
    setDockBelow(!!bounds && top < bounds.top + bounds.height / 2)
  }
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
        const value = selection.toString().trim()
        if (value && selection.rangeCount) {
          setClicked(undefined)
          placeBar(selection.getRangeAt(0).getBoundingClientRect().top)
        }
        select(value)
      } else {
        select('')
      }
    }
    document.addEventListener('selectionchange', capture)
    return () => document.removeEventListener('selectionchange', capture)
  }, [])
  const saved = comparison?.saved
  const revealed = useRef<HTMLElement[] | null>(null)
  const canInteract = !!edit
  useEffect(() => {
    if (!find) return
    const original = saved && textTargets(saved)
    targets.current = new WeakMap()
    // The overlay is a review aid only. Keep both the canvas and exported bytes unchanged.
    const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    const baseline = saved ? normalize(JSON.stringify(saved)) : ''
    const candidate = saved ? normalize(JSON.stringify(resume)) : ''
    for (const sheet of pages) {
      for (const node of sheet.querySelectorAll('.selectable span')) {
        const text = saved ? normalize(node.textContent ?? '') : ''
        const row = find(node.textContent ?? '')
        const prior = row && original?.(row.text)
        const moved = prior && (prior.path !== row?.path || prior.line !== row?.line)
        if (row && canInteract) targets.current.set(node, row)
        node.classList.toggle('editable-text', !!row && canInteract)
        node.classList.toggle(
          'modified',
          !!baseline &&
            text.length >= 6 &&
            candidate.includes(text) &&
            (!baseline.includes(text) || !!moved) &&
            !/^(summary|experience|education|projects|skills|awardscertifications)$/.test(text),
        )
      }
    }
  }, [pages, saved, resume, find, canInteract])
  useEffect(() => {
    if (!busy && canShow && saved && resume !== saved && revealed.current !== pages) {
      const mark = area.current?.querySelector('.modified')
      if (mark && area.current?.clientHeight) {
        revealed.current = pages
        const page = pages.findIndex(sheet => sheet.contains(mark))
        if (zoom === 'page' && page >= 0) jump(page + 1)
        else mark.scrollIntoView({ block: 'center', inline: 'nearest' })
      }
    }
  }, [pages, saved, resume, busy, canShow, zoom])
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
      designVisible(el.clientWidth > 690)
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
    setClicked(undefined)
    setError('')
    const key = JSON.stringify(resume)
    function show(proof: Proof) {
      const { sheets, layout, blob } = proof
      recent.current =
        sheets.length === 1 ? [proof, ...recent.current.filter((p) => p.key !== key).slice(0, 1)] : []
      const first = sheets[0]?.querySelector('canvas')
      if (first) capturePage.current?.(first)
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
            <PanelsTopLeft /> Restyle page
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
      {text && !busy && (text.length <= maxSelectionLength || currentTarget) && (
        <div className={'pdf-selection-bar' + (dockBelow ? ' dock-bottom' : '')}
          role="group" aria-label="Selected PDF actions"
          onPointerDown={e => e.preventDefault()}>
          {!currentTarget?.heading && text.length <= maxSelectionLength && <>
            <button type="button" className="primary-pill" onClick={() => act(quote)}>
              {clicked && shorten ? 'Improve' : 'Ask in chat'}
            </button>
            {shorten && <button type="button" onClick={() => act(shorten)}>Shorten</button>}
          </>}
          {currentTarget && edit && <button type="button" onClick={() => {
            edit(currentTarget)
            dismiss()
          }}>{currentTarget.heading ? 'Edit section' : 'Edit'}</button>}
          <button type="button" aria-label="Dismiss" onClick={dismiss}><X size={15} /></button>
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
        onPointerDown={() => { select(''); setClicked(undefined) }}
        onClick={event => {
          if (busy || !edit || window.getSelection()?.toString().trim()) return
          const target = targets.current.get(event.target as Element)
          if (!target) return
          placeBar(event.clientY)
          setClicked(target)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && text) { e.stopPropagation(); dismiss(); return }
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
              <PaperSkeleton />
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
              : report?.warnings.some(w => w.startsWith('Your summary appears below'))
                ? 'Check summary placement'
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
