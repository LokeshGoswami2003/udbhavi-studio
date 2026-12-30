import { createServer, request, type IncomingMessage, type RequestListener } from 'node:http'
import { isIP, type AddressInfo } from 'node:net'
import { once } from 'node:events'
import { Readable, type Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { timingSafeEqual } from 'node:crypto'

type Fields = Record<string, string> | null
type Multi = Record<string, string[]> | null
export type GatewayEvent = {
  path: string
  httpMethod: string
  headers?: Fields
  multiValueHeaders?: Multi
  queryStringParameters?: Fields
  multiValueQueryStringParameters?: Multi
  body?: string | null
  isBase64Encoded?: boolean
}
export type Metadata = { statusCode: number; headers: Record<string, string>; cookies?: string[] }
type Output = (metadata: Metadata) => Writable
export type Target = 'api' | 'preview'

function fields(single: Fields | undefined, multi: Multi | undefined, lower = false) {
  const result = new Map<string, string[]>()
  const key = (name: string) => (lower ? name.toLowerCase() : name)
  for (const [name, value] of Object.entries(single ?? {})) result.set(key(name), [value])
  const seen = new Set<string>()
  for (const [name, values] of Object.entries(multi ?? {})) {
    const k = key(name)
    result.set(k, seen.has(k) ? [...result.get(k)!, ...values] : values)
    seen.add(k)
  }
  return result
}

// CloudFront must overwrite the origin secret and generate the viewer address.
// Never trust a viewer's Host, Forwarded or X-Forwarded-* fields.
function viewer(address: string) {
  const match = /^\[?([0-9a-f.:]+?)\]?:(\d{1,5})$/i.exec(address)
  if (!match || !isIP(match[1]) || Number(match[2]) > 65535) return
  return match[1]
}

function metadata(response: IncomingMessage): Metadata {
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(response.headers)) {
    if (
      typeof value !== 'string' ||
      ['connection', 'keep-alive', 'transfer-encoding', 'date'].includes(name)
    )
      continue
    headers[name] = value
  }
  headers['cache-control'] = 'no-store'
  return { statusCode: response.statusCode!, headers, cookies: response.headers['set-cookie'] }
}

export function gateway(app: RequestListener, target: Target, origin: string, key: string) {
  if (!origin?.startsWith('https://') || new URL(origin).origin !== origin || !key || key.length < 32)
    throw new Error('Configure PUBLIC_ORIGIN and STUDIO_ORIGIN_SECRET for CloudFront.')
  const expected = Buffer.from(key)
  const host = new URL(origin).host
  // Use Node's HTTP implementation for Express and Better Auth. One private
  // listener per warm environment, never a second public endpoint.
  const server = createServer(app)
  let listening: Promise<number> | undefined
  async function listen() {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    server.unref()
    return (server.address() as AddressInfo).port
  }
  async function invoke(event: GatewayEvent, output: Output, signal?: AbortSignal) {
    const fail = (statusCode: number) =>
      pipeline(
        Readable.from([JSON.stringify({ error: 'Studio could not serve this request.' })]),
        output({
          statusCode,
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        }),
      )
    const input = fields(event.headers, event.multiValueHeaders, true)
    const one = (name: string) => (input.get(name)?.length === 1 ? input.get(name)![0] : '')
    const secret = Buffer.from(one('x-studio-origin'))
    const ip = viewer(one('cloudfront-viewer-address'))
    if (!ip || secret.length !== expected.length || !timingSafeEqual(expected, secret)) return fail(403)
    const { path, httpMethod: method } = event
    if (!['GET', 'POST', 'DELETE'].includes(method) || !/^\/(?:health|api\/[a-zA-Z0-9_/-]+)$/.test(path))
      return fail(404)
    const preview = /^\/api\/preview\/?$/i.test(path)
    if ((target === 'preview') !== preview || (preview && method !== 'POST')) return fail(404)
    const headers: Record<string, string> = { host, 'x-forwarded-proto': 'https', 'x-forwarded-for': ip }
    for (const name of ['origin', 'content-type', 'accept', 'cookie', 'sec-fetch-site', 'user-agent']) {
      const values = input.get(name)
      if (!values) continue
      if (values.length !== 1 && name !== 'cookie') return fail(400)
      const value = values.join('; ')
      if (/[^\t\x20-\x7e\x80-\xff]/.test(value)) return fail(400)
      headers[name] = value
    }
    if (method !== 'GET' && headers.origin !== origin) return fail(403)
    const query = new URLSearchParams()
    for (const [name, values] of fields(
      event.queryStringParameters,
      event.multiValueQueryStringParameters,
    ))
      for (const value of values) query.append(name, value)
    const body = Buffer.from(event.body ?? '', event.isBase64Encoded ? 'base64' : 'utf8')
    if (body.length > 384 * 1024) return fail(413)
    if (body.length || method !== 'GET') headers['content-length'] = String(body.length)
    let response: IncomingMessage
    try {
      const port = await (listening ??= listen())
      response = await new Promise<IncomingMessage>((resolve, reject) => {
        const client = request(
          {
            host: '127.0.0.1',
            port,
            agent: false,
            method,
            path: path + (query.size ? '?' + query : ''),
            headers,
            signal,
          },
          resolve,
        )
        client.on('error', reject)
        client.end(body)
      })
    } catch {
      return fail(502)
    }
    const meta = metadata(response)
    if (Buffer.byteLength(JSON.stringify(meta)) + 8 > 16384) {
      response.destroy()
      return fail(502)
    }
    // Flush metadata even for bodyless redirects. Backpressure propagates
    // through the HTTP socket to Express for chat, archives and binary PDFs.
    const stream = output(meta)
    stream.write('')
    await pipeline(response, stream, { signal })
  }
  return { invoke, close: () => server[Symbol.asyncDispose]() }
}
