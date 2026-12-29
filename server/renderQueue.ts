import { Worker } from 'node:worker_threads'
import { timeRender } from './turnMetrics.ts'
import { schema, type Layout, type Resume } from '../shared/resume.ts'
import { digest, Problem } from './store.ts'

// Reuse only the exact preview already measured by this server for the same
// owner. Never accept client measurements or retain PDF bytes or page images.
export function recentLayouts() {
  const entries = new Map<string, { key: string; layout: Layout; timer: NodeJS.Timeout }>()
  // Older saved entries may have a different property order from the parsed preview.
  const fingerprint = (resume: Resume) => digest(JSON.stringify(schema.parse(resume)))
  function forget(owner: string) {
    clearTimeout(entries.get(owner)?.timer)
    entries.delete(owner)
  }
  return {
    remember(owner: string, resume: Resume, layout: Layout) {
      forget(owner)
      if (entries.size >= 64) forget(entries.keys().next().value!)
      entries.set(owner, {
        key: fingerprint(resume),
        layout: structuredClone(layout),
        timer: setTimeout(() => forget(owner), 120000).unref(),
      })
    },
    read(owner: string, resume: Resume) {
      const entry = entries.get(owner)
      if (entry && entry.key === fingerprint(resume)) return structuredClone(entry.layout)
    },
    forget,
  }
}

type Result = { pdf: Buffer; layout: Layout; images?: Uint8Array[] }
type Job = {
  timing: ReturnType<typeof timeRender>
  resume: Resume
  visualReview: boolean
  signal?: AbortSignal
  cancel: () => void
  resolve: (result: Result) => void
  reject: (error: Error) => void
}

// One renderer per process. Avoid competing with authentication for memory,
// and let the HTTP loop serve small requests during expensive layout passes.
let worker: Worker | undefined
let current: Job | undefined
let timer: NodeJS.Timeout | undefined
let timedOut = false
const waiting: Job[] = []
function interrupted() {
  return new Problem(503, 'PDF generation was interrupted. Please try again.')
}
function finish(error?: Error, result?: Result) {
  clearTimeout(timer)
  if (current) current.signal?.removeEventListener('abort', current.cancel)
  if (error) current?.reject(error)
  else if (result) current?.resolve(result)
  current = undefined
  worker?.unref()
  drain()
}
function drain() {
  if (current) return
  current = waiting.shift()
  if (!current) return
  current.timing?.dispatch()
  timedOut = false
  if (!worker) {
    let renderer: Worker
    try {
      renderer = new Worker(new URL('./renderWorker.ts', import.meta.url))
    } catch {
      finish(interrupted())
      return
    }
    worker = renderer
    const lost = () => {
      if (renderer !== worker) return
      worker = undefined
      void renderer.terminate()
      finish(timedOut ? new Problem(503, 'The PDF preview took too long. Please try again.') : interrupted())
    }
    renderer.on('error', lost)
    renderer.on('exit', lost)
    renderer.on('messageerror', lost)
    renderer.on('message', (data: Result | { error: string }) => {
      // A reply already in transit can arrive after terminate(). Wait for
      // exit before dispatching another job to a replacement worker.
      if (renderer !== worker || timedOut) return
      if ('error' in data) finish(new Problem(422, data.error))
      else if (current?.signal?.aborted) finish(new Problem(499, 'Preview cancelled.'))
      else
        finish(undefined, {
          ...data,
          pdf: Buffer.from(data.pdf.buffer, data.pdf.byteOffset, data.pdf.byteLength),
        })
    })
  }
  const active = worker
  active.ref()
  timer = setTimeout(() => {
    timedOut = true
    void active.terminate()
  }, 25000)
  try {
    active.postMessage({ resume: current.resume, visualReview: current.visualReview })
  } catch {
    // Synchronous dispatch failures produce no worker event to free the queue.
    finish(interrupted())
  }
}
export function compose(resume: Resume, signal?: AbortSignal, visualReview = false): Promise<Result> {
  const timing = timeRender(signal)
  const work = new Promise<Result>((resolve, reject) => {
    if (signal?.aborted) return reject(new Problem(499, 'Preview cancelled.'))
    if (waiting.length >= 12)
      return reject(new Problem(503, 'PDF generation is busy. Try again shortly.'))
    const job: Job = { resume, visualReview, signal, resolve, reject, cancel, timing }
    function cancel() {
      // Keep a busy worker alive, but release a cancelled caller and its queue slot immediately.
      const index = waiting.indexOf(job)
      if (index >= 0) waiting.splice(index, 1)
      reject(new Problem(499, 'Preview cancelled.'))
    }
    signal?.addEventListener('abort', cancel, { once: true })
    waiting.push(job)
    drain()
  })
  return timing ? work.finally(timing.finish) : work
}
