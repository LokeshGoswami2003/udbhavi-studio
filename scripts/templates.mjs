import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { compose } from '../server/pdf.ts'
import { gallerySample } from './gallery-samples.ts'
import { schema, templates } from '../shared/resume.ts'

// Optional review bundle stays out of the production site and Git.
const exportSamples = process.argv.includes('--samples')
const dir = 'tmp/template-samples'
const report = {}
if (exportSamples) await mkdir(dir, { recursive: true })
// Use the actual renderer and a different fictional candidate for each field.
for (const template of templates) {
  const resume = schema.parse(gallerySample(template))
  const { pdf, layout } = await compose(resume)
  if (layout.pages !== 1) throw new Error(template + ' no longer fits the sample')
  const task = getDocument({ data: new Uint8Array(pdf), verbosity: 0 })
  try {
    const doc = await task.promise
    const page = await doc.getPage(1)
    const viewport = page.getViewport({ scale: 1.1 })
    const { canvas } = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
    await page.render({ canvas, viewport }).promise
    await writeFile('public/templates/' + template + '.png', canvas.toBuffer('image/png'))
    if (exportSamples) {
      await writeFile(dir + '/' + template + '.pdf', pdf)
      await writeFile(dir + '/' + template + '.json', JSON.stringify(resume, null, 2) + '\n')
      report[template] = layout
    }
  } finally {
    await task.destroy()
  }
}
if (exportSamples) await writeFile(dir + '/measurements.json', JSON.stringify(report, null, 2) + '\n')
