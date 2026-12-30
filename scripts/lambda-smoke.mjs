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
const { stagingBedrock } = await import('./server/bedrock.ts')
const staging = { ...stagingBedrock, AWS_LAMBDA_FUNCTION_NAME: 'udbhavi-staging-api' }
for (const [key, value] of [
  ['AWS_LAMBDA_FUNCTION_NAME', 'udbhavi-production-api'],
  ['BEDROCK_REGION', process.env.AWS_REGION],
  ['BEDROCK_MODEL_ID', 'other'],
  ['KIMI_VISUAL_REVIEW', 'true'],
  ['AI_DAILY_MICROS', undefined],
  ['AI_ATTEMPT_MICROS', '1'],
  ['AI_SHARED_DAILY_CALLS', '21'],
  ['AI_PRICE_REVISION', 'unknown'],
]) {
  Object.assign(process.env, staging)
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
  const invalid = await import('./server/lambda.mjs?' + key)
  await assert.rejects(invoke(invalid.api, '/api/session'), {
    message: key === 'AWS_LAMBDA_FUNCTION_NAME'
      ? 'Bedrock is restricted to the private staging API.'
      : 'Invalid staging Bedrock setting: ' + key,
  })
}
Object.assign(process.env, staging)
const valid = await import('./server/lambda.mjs?staging')
const anonymous = await invoke(valid.api, '/api/session')
assert.equal(anonymous.status, 200)
assert.equal(anonymous.json.bedrock, false)
for (const key of Object.keys(stagingBedrock)) delete process.env[key]
process.env.AWS_LAMBDA_FUNCTION_NAME = 'smoke'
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
