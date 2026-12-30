// AWS Node.js 24 supplies awslambda. Each function config selects one export.
// Initialize once per execution environment, leaving cleanup independent of HTTP.
import { connection } from './database.ts'
import { stagingBedrock } from './bedrock.ts'

function runtimeDatabase() {
  const url = process.env.DATABASE_URL
  if (!connection(url).ssl || process.env.DIRECT_DATABASE_URL)
    throw new Error('Lambda requires a remote runtime database only.')
  return url
}

async function start(target) {
  const { PUBLIC_ORIGIN: origin, STUDIO_ORIGIN_SECRET: secret } = process.env
  if (
    !origin ||
    !secret ||
    secret === process.env.BETTER_AUTH_SECRET ||
    process.env.STUDIO_LOCAL_MAIL === 'true'
  )
    throw new Error('Invalid hosted origin, origin secret or mail configuration.')
  if (target === 'api' && process.env.ENABLE_BEDROCK === 'true') {
    if (process.env.AWS_LAMBDA_FUNCTION_NAME !== 'udbhavi-staging-api')
      throw new Error('Bedrock is restricted to the private staging API.')
    for (const [key, value] of Object.entries(stagingBedrock)) {
      if (process.env[key] !== value) throw new Error('Invalid staging Bedrock setting: ' + key)
    }
  }
  const url = runtimeDatabase()
  const [{ buildApp }, { gateway }, { openPostgres }] = await Promise.all([
    import('./app.ts'),
    import('./gateway.ts'),
    import('./postgres.ts'),
  ])
  const store = openPostgres(url)
  if (target === 'api' && process.env.ENABLE_BEDROCK === 'true' && !store.aiReady)
    throw new Error('Set AI price and spend limits before enabling Bedrock.')
  const { app } = buildApp(store, false, undefined, undefined, target === 'preview')
  return gateway(app, target, origin, secret)
}

function streaming(target) {
  let ready
  return awslambda.streamifyResponse(async (event, stream, context) => {
    const server = await (ready ??= start(target))
    const deadline = AbortSignal.timeout(Math.max(1, context.getRemainingTimeInMillis() - 1500))
    await server.invoke(event, (meta) => awslambda.HttpResponseStream.from(stream, meta), deadline)
  })
}

export const api = streaming('api')
export const preview = streaming('preview')

export async function cleanup() {
  runtimeDatabase()
  const worker = await import('./cleanup.ts')
  try {
    return { acquired: await worker.cleanup() }
  } catch {
    throw new Error('Studio expiry batch failed.')
  }
}
