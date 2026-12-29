import { parentPort } from 'node:worker_threads'
import { compose, pageLimit } from './pdf.ts'
import { maxDocumentPages, type Resume } from '../shared/resume.ts'

parentPort!.on(
  'message',
  async ({ resume, visualReview }: { resume: Resume; visualReview: boolean }) => {
    try {
      if (!visualReview) {
        const result = await compose(resume, maxDocumentPages)
        const { buffer, byteLength } = result.pdf
        // Transfer only an owned buffer. Small pooled buffers must be cloned.
        const owned = buffer instanceof ArrayBuffer && buffer.byteLength === byteLength
        return parentPort!.postMessage(result, owned ? [buffer] : [])
      }
      // Masking changes only drawing, never line measurement. Larger documents
      // still get a layout, but never rasterize or send more than three pages.
      const { pdf, layout } = await compose(resume, maxDocumentPages, true)
      if (layout.pages > 3) return parentPort!.postMessage({ pdf: Buffer.alloc(0), layout })
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
      const { createCanvas } = await import('@napi-rs/canvas')
      const task = getDocument({ data: new Uint8Array(pdf) })
      const images: Uint8Array[] = []
      try {
        const doc = await task.promise
        for (let number = 1; number <= doc.numPages; number++) {
          const page = await doc.getPage(number)
          const viewport = page.getViewport({ scale: 900 / page.getViewport({ scale: 1 }).width })
          const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
          try {
            await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise
            images.push(canvas.toBuffer('image/png'))
          } finally {
            canvas.width = canvas.height = 1
            page.cleanup()
          }
        }
      } finally {
        await task.destroy()
      }
      // Send exactly one terminal message, even if PDF.js cleanup fails.
      parentPort!.postMessage({ pdf: Buffer.alloc(0), layout, images })
    } catch (error) {
      parentPort!.postMessage({
        error:
          error === pageLimit
            ? pageLimit.message
            : 'Unable to render this draft. Check the document formatting.',
      })
    }
  },
)
