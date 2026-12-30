import type { PdfDesign } from '../shared/pdfDesign.ts'
import { bareGithubUrls, indexPrintedUrls, linkKey, safeLink } from '../shared/contact.ts'
import { maxDocumentPages, schema, type Layout, type Resume, type Project } from '../shared/resume.ts'
import { chatStream, type ChatControls, type ChatEvent } from '../shared/chat.ts'
import { scanReader } from './scan.ts'
import type { ImportLine } from './importText.ts'

// Keep all valid PDF/DOCX link annotations even when visible text omits the
// scheme (e.g. bare github.com/user/repo), plus normalized bare github.com paths.
export function collectLinks(source: string, detected: Iterable<string>) {
  const ordered: string[] = []
  const seen = new Set<string>()
  const seenBase = new Set<string>()
  const add = (url: string, skipIfBaseExists = false) => {
    if (!safeLink(url)) return
    const key = linkKey(url)
    const base = linkKey(url.split(/[?#]/,1)[0])
    if (seen.has(key) || (skipIfBaseExists && seenBase.has(base))) return
    seen.add(key)
    seenBase.add(base)
    ordered.push(url)
  }
  for (const url of detected) add(url)
  for (const url of bareGithubUrls(source)) add(url, true)
  if (ordered.length <= 40) return ordered
  // Prioritize links that are not already verbatim with scheme in source text.
  const isPrinted = indexPrintedUrls(source)
  const hidden: string[] = []
  const printed: string[] = []
  for (const url of ordered) {
    if (isPrinted(url)) printed.push(url)
    else hidden.push(url)
    if (hidden.length === 40) return hidden
  }
  return hidden.concat(printed.slice(0, 40 - hidden.length))
}
// Keep the PDF renderer off the initial onboarding path.
export async function loadPdf(data: ArrayBuffer) {
  const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  GlobalWorkerOptions.workerSrc = worker
  const task = getDocument({ data })
  try {
    return { task, pdf: await task.promise }
  } catch (error) {
    await task.destroy()
    throw error
  }
}

export async function renderPreview(resume: Resume, signal: AbortSignal) {
  const response = await fetch('/api/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(resume),
  })
  if (response.status === 401) location.replace('/')
  if (response.status === 429) throw new Error('Preview is busy. Wait a minute and try again.')
  if (!response.ok)
    throw new Error(
      (await response.json().catch(() => null))?.error ??
        'Check field lengths and links in Edit, then retry.',
    )
  const layout: Layout = JSON.parse(decodeURIComponent(response.headers.get('X-Studio-Layout')!))
  const blob = await response.blob()
  return { blob, layout }
}

async function request(path: string, body: unknown, method: string, chat?: ChatControls, signal = chat?.signal) {
  const result = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(chat && { Accept: chatStream }) },
    body: JSON.stringify(body),
    signal,
  })
  if (result.status === 401 && typeof window !== 'undefined') location.replace('/')
  if (!result.ok) {
    const detail = await result.json().catch(() => null)
    throw Object.assign(new Error(detail?.error ?? 'The server couldn’t complete that request.'), {
      status: result.status,
      resetAt: detail?.resetAt,
      uncertain: !detail?.error && (result.status===502 || result.status===504),
    })
  }
  return result
}
export async function api<T>(path: string, body?: unknown, method = body ? 'POST' : 'GET', signal?: AbortSignal): Promise<T> {
  return (await request(path, body, method, undefined, signal)).json()
}

export async function sendChat(path: string, body: object, controls: ChatControls): Promise<Project> {
  try {
    return await readReply(path,body,controls)
  } catch (error) {
    if (controls.signal?.aborted && 'turnId' in body && 'thread' in body) {
      // Abort closes the browser stream immediately. Explicitly stop the turn
      // as well, since the gateway may keep the Lambda invocation running.
      try {
        await api(path + '/stop', { turnId: body.turnId, thread: body.thread }, 'POST', AbortSignal.timeout(5000))
      } catch {
        throw new Error('I couldn’t confirm the stop. Check the latest résumé before sending again.')
      }
    }
    controls.signal?.throwIfAborted()
    // A broken stream can mean the commit succeeded but the last packet
    // never arrived. Check the same thread with a read, never a second POST.
    // An explicit Studio error (including a Kimi timeout) is authoritative.
    if (error instanceof Error && 'status' in error && !('uncertain' in error && error.uncertain)) throw error
    if ('turnId' in body && typeof body.turnId === 'string' && 'thread' in body && typeof body.thread === 'string') {
      controls.progress?.('reconnecting')
      const timeout = AbortSignal.timeout(5000)
      const signal = controls.signal ? AbortSignal.any([timeout, controls.signal]) : timeout
      try {
        const result = await fetch('/api' + path + '?copyTurn=' + encodeURIComponent(body.turnId), { cache:'no-store', signal })
        if (result.ok) {
          const project: Project = await result.json()
          if (project.threads.some(t => t.messages.some(m => m.from === 'studio' && m.turnId === body.turnId))) return project
        }
      } catch {
        controls.signal?.throwIfAborted()
      }
    }
    throw new Error('The connection closed before I could confirm the reply. Your message is here to retry.')
  }
}

async function readReply(path: string, body: object, controls: ChatControls): Promise<Project> {
  const response = await request(path, body, 'POST', controls)
  if (!response.headers.get('content-type')?.startsWith(chatStream)) return response.json()
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      buffer += chunk.value
      let end: number
      while ((end = buffer.indexOf('\n')) !== -1) {
        const event: ChatEvent = JSON.parse(buffer.slice(0, end))
        buffer = buffer.slice(end + 1)
        if ('error' in event) throw Object.assign(new Error(event.error), { status: event.status, resetAt: event.resetAt })
        if ('project' in event) return event.project
        if ('delta' in event) controls.onDelta?.(event.delta)
        else if ('resetStream' in event) controls.onResetStream?.()
        else controls.progress?.(event.stage)
      }
    }
    throw new Error('The connection closed before the reply arrived. Check your résumé before retrying.')
  } finally {
    // A terminal event can arrive before EOF. Release the underlying response
    // without letting transport cleanup delay or replace the chat result.
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export async function extract(file: File, onPage?: (page: number, total: number, scan?: boolean) => void,
  signal = new AbortController().signal) {
  const scans: number[] = []
  const unreadable: number[] = []
  if (!file.size) throw new Error('This file is empty. Choose a résumé that contains text.')
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose a file under 5 MB.')
  if (/\.json$/i.test(file.name)) {
    const parsed = schema.safeParse(await file.text().then(text => JSON.parse(text)).catch(() => undefined))
    if (!parsed.success) throw new Error('We couldn’t open this backup. Choose a résumé backup downloaded from Udbhavi Studio.')
    return { resume: parsed.data, hasDesign: true, source: '', links: [] as string[], scans, unreadable }
  }
  const { mapRows, textLines } = await import('./importText.ts')
  signal.throwIfAborted()
  let design: PdfDesign | undefined
  const lines: ImportLine[] = []
  const links = new Set<string>()
  function collect(result: { lines: ImportLine[]; links: string[] }) {
    for (const row of result.lines) lines.push(row)
    for (const url of result.links) links.add(url)
  }
  if (/\.docx$/i.test(file.name)) {
    const { docxLines } = await import('./importLines.ts')
    try {
      collect(docxLines(new Uint8Array(await file.arrayBuffer())))
    } catch (error) {
      if (error instanceof Error && /^(?:Choose|This |No |The document)/i.test(error.message)) throw error
      throw new Error('We couldn’t read this Word file. Save a new copy as a Word document (.docx) or PDF and try again.')
    }
  } else if (/\.pdf$/i.test(file.name)) {
    const { task, pdf } = await loadPdf(await file.arrayBuffer()).catch((error) => {
      throw new Error(error?.name === 'PasswordException'
        ? 'This PDF needs a password. Choose an unlocked copy.'
        : 'We couldn’t open this PDF. Save a fresh PDF or try a Word file.')
    })
    const reader = scanReader(signal)
    try {
      if (pdf.numPages > maxDocumentPages) throw new Error('Choose a résumé with at most ' + maxDocumentPages + ' pages.')
      const info = await pdf
        .getMetadata()
        .then((m) => m.info)
        .catch(() => undefined)
      const [{ pdfDocumentLines }, { decodeDesign }] = await Promise.all([
        import('./importLines.ts'),
        import('../shared/pdfDesign.ts'),
      ])
      design = decodeDesign(info)
      collect(await pdfDocumentLines(pdf, design, onPage, async page => {
        signal.throwIfAborted()
        onPage?.(page.pageNumber, pdf.numPages, true)
        const timeout = AbortSignal.timeout(60000)
        const stop = AbortSignal.any([signal, timeout])
        try {
          const text = await Promise.race([
            reader.read(page),
            new Promise<never>((_, reject) => stop.addEventListener('abort', () => reject(stop.reason), { once: true })),
          ])
          const lines = textLines(text)
          if (lines.some(row => /[a-z]{2}/i.test(row.text))) {
            scans.push(page.pageNumber)
            return lines
          }
        } catch {
          signal.throwIfAborted()
        }
        unreadable.push(page.pageNumber)
        return []
      }))
      signal.throwIfAborted()
    } finally {
      reader.close()
      await task.destroy()
    }
  } else if (/\.txt$/i.test(file.name)) {
    const raw = await file.text()
    if (raw.length > 30000) throw new Error('Choose a shorter document.')
    for (const row of textLines(raw)) lines.push(row)
  } else throw new Error('Choose a PDF, Word document (.docx), text file (.txt) or Studio backup.')
  const source = lines
    .map((l) => l.text)
    .join('\n')
    .trim()
  if (source.length < 10)
    throw new Error(unreadable.length ? 'No readable text found. Try a clearer English scan, a text-based PDF or a Word file.' : 'No readable text found. Try a PDF with selectable text, a Word document or a text file.')
  if (source.length > 30000) throw new Error('Choose a shorter document.')
  return {
    scans, unreadable,
    resume: mapRows(lines, design),
    hasDesign: !!design,
    source,
    links: collectLinks(source, links),
  }
}
