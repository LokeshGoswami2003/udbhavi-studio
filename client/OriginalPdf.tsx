import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle, ZoomIn, ZoomOut } from 'lucide-react'
import { loadPdf } from './io.ts'
import { raster } from './scan.ts'

// Keep the input on this device. Only the generated preview calls /api/preview.
export function OriginalPdf({ file }: { file: File }) {
  const [page, turn] = useState(1)
  const [pages, count] = useState(0)
  const [large, zoom] = useState(false)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const holder = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let current = true
    setState('loading')
    async function show() {
      const { pdf, task } = await loadPdf(await file.arrayBuffer())
      try {
        if (!current) return
        count(pdf.numPages)
        const sheet = await raster(await pdf.getPage(page), 1800)
        if (!current) return
        sheet.role = 'img'
        sheet.ariaLabel = 'Original PDF page ' + page
        holder.current?.replaceChildren(sheet)
        holder.current?.parentElement?.scrollTo(0, 0)
        setState('ready')
      } finally {
        await task.destroy()
      }
    }
    void show().catch(() => {
      if (current) setState('error')
    })
    return () => {
      current = false
    }
  }, [file, page])
  return (
    <>
      <div className="draft-pdf-bar">
        <small role="status">
          {pages ? 'Page ' + page + ' of ' + pages + ' · On this device' : 'Opening original…'}
        </small>
        <span className="grow" />
        {pages > 1 && (
          <>
            <button
              className="icon"
              aria-label="Previous original page"
              disabled={page === 1 || state === 'loading'}
              onClick={() => turn(page - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon"
              aria-label="Next original page"
              disabled={page === pages || state === 'loading'}
              onClick={() => turn(page + 1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
        <button
          className="icon"
          aria-label={large ? 'Fit original page' : 'Enlarge original page'}
          onClick={() => zoom(!large)}
        >
          {large ? <ZoomOut /> : <ZoomIn />}
        </button>
      </div>
      <div className={'draft-paper' + (large ? ' large' : '')}>
        {state === 'loading' && <LoaderCircle className="spin" />}
        {state === 'error' && <p role="alert">Couldn’t show this page. Check the extracted text.</p>}
        <div hidden={state !== 'ready'} ref={holder} />
      </div>
    </>
  )
}
