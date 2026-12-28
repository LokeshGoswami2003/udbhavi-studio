import type { PDFPageProxy } from 'pdfjs-dist'
import type { Worker } from 'tesseract.js'
import { textLines } from './importText.ts'

// Cap raster dimensions even if the PDF declares an unusually large sheet.
export async function raster(page: PDFPageProxy, longest: number) {
  const bounds = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({
    scale: Math.min(4, longest / Math.max(bounds.width, bounds.height)),
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({ canvas, viewport, background: 'white' }).promise
  return canvas
}

export function scanReader(signal: AbortSignal) {
  let worker: Promise<Worker> | undefined
  // The recognition engine and language model are first-party assets.
  // Only local pixels go to the worker. Reuse it within this file only.
  async function start() {
    const { createWorker } = await import('tesseract.js')
    signal.throwIfAborted()
    const base = location.origin + '/reader/'
    return new Promise<Worker>((resolve, reject) => {
      createWorker('eng', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core.js',
        langPath: base.slice(0, -1),
        workerBlobURL: false,
        cacheMethod: 'none',
        errorHandler: reject,
      }).then(resolve, reject)
    })
  }
  return {
    async read(page: PDFPageProxy) {
      signal.throwIfAborted()
      const canvas = await raster(page, 2200)
      try {
        signal.throwIfAborted()
        const engine = await (worker ??= start())
        signal.throwIfAborted()
        const { data } = await engine.recognize(canvas)
        signal.throwIfAborted()
        return textLines(data.text)
      } finally {
        canvas.width = canvas.height = 0
      }
    },
    close() {
      if (worker) void worker.then((w) => w.terminate()).catch(() => {})
    },
  }
}
