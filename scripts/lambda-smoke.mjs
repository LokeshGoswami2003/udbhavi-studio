import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Writable } from 'node:stream'

const key = randomBytes(32).toString('hex')
Object.assign(process.env, {
  AWS_LAMBDA_FUNCTION_NAME: 'smoke',
  AWS_REGION: 'ap-southeast-1',
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://restricted@db.invalid/studio',
  PUBLIC_ORIGIN: 'https://studio.example.org',
  STUDIO_ORIGIN_SECRET: key,
  BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
  GOOGLE_CLIENT_ID: 'test',
  GOOGLE_CLIENT_SECRET: 'test',
})
globalThis.awslambda = {
  streamifyResponse: (fn) => fn,
  HttpResponseStream: {
    from: (stream, meta) => {
      stream.meta = meta
      return stream
    },
  },
}
const handlers = await import('./server/lambda.mjs')
const { compose } = await import('./server/renderQueue.ts')
const { sample } = await import('./shared/resume.ts')
for (const name of ['api', 'preview', 'cleanup']) assert.equal(typeof handlers[name], 'function')
async function invoke(fn, path, method = 'GET') {
  const chunks = []
  const stream = new Writable({
    write(chunk, _encoding, next) {
      chunks.push(chunk)
      next()
    },
  })
  await fn(
    {
      path,
      httpMethod: method,
      headers: {
        Origin: process.env.PUBLIC_ORIGIN,
        'x-studio-origin': key,
        'CloudFront-Viewer-Address': '192.0.2.1:443',
        'content-type': 'application/json',
      },
    },
    stream,
    { getRemainingTimeInMillis: () => 30000 },
  )
  return { status: stream.meta.statusCode, json: JSON.parse(Buffer.concat(chunks)) }
}
// Each imported handler has its own cold-start configuration cache.
process.env.DIRECT_DATABASE_URL = process.env.DATABASE_URL
await assert.rejects(handlers.cleanup(), /remote runtime database/)
delete process.env.DIRECT_DATABASE_URL
process.env.ENABLE_BEDROCK = 'true'
const wrongRegion = await import('./server/lambda.mjs?wrong-region')
await assert.rejects(invoke(wrongRegion.api, '/api/session'), /India Bedrock/)
process.env.BEDROCK_REGION = 'ap-south-1'
const noBudget = await import('./server/lambda.mjs?missing-budget')
await assert.rejects(invoke(noBudget.api, '/api/session'), /spend limits/)
delete process.env.ENABLE_BEDROCK
assert.equal((await invoke(handlers.api, '/health')).status, 200)
delete process.env.GOOGLE_CLIENT_ID
delete process.env.GOOGLE_CLIENT_SECRET
for (let i = 0; i < 2; i++) {
  const welcome = await invoke(handlers.api, '/api/session')
  assert.equal(welcome.status, 200)
  assert.equal(welcome.json.account, null)
  assert.equal((await invoke(handlers.preview, '/api/preview', 'POST')).status, 401)
}
assert.equal((await invoke(handlers.api, '/api/preview', 'POST')).status, 404)
const { pdf } = await compose(sample)
assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
const { images } = await compose(sample, undefined, true)
assert.ok(images?.length)
console.log('Packaged handlers, warm requests, fonts, PDF worker and native image rendering passed.')
