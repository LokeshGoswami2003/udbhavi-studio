import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { template } from './template.mjs'
const r = template.Resources
const end = new RegExp('^' + template.Parameters.ScheduleEnd.AllowedPattern + '$')
assert.equal(r.ExpiryBatch.Properties.EndDate.Ref, 'ScheduleEnd')
assert.ok(end.test('2026-12-30T12:00:00.000Z'))
assert.ok(!end.test('2026-12-30T12:00:00Z'))
const dist = r.Edge.Properties.DistributionConfig
const token = 'b'.repeat(64)
const digest = createHash('sha256').update(token).digest('hex')
const code = r.Gate.Properties.FunctionCode['Fn::Sub']
  .replace('${GateDigest}', digest)
  .replace('${Expires}', '1234567890000')
function access(now, uri, value) {
  const request = { uri, headers: {} }
  if (value) request.headers['x-studio-stage'] = { value }
  return runInNewContext(code + ';handler({request})', {
    request,
    require: (name) => {
      assert.equal(name, 'crypto')
      return { createHash }
    },
    Date: { now: () => now },
  })
}
for (const route of ['/', '/assets/a.js', '/health', '/api/session', '/api/preview']) {
  assert.equal(access(100, route).statusCode, 403)
  assert.equal(access(100, route, 'a'.repeat(64)).statusCode, 403)
  assert.equal(access(1234567890000, route, token).statusCode, 403)
  const passed = access(100, route, token)
  assert.equal(passed.uri, route)
  assert.equal(passed.headers['x-studio-stage'], undefined)
}
for (const route of ['/api/auth/code', '/api/auth/verify', '/api/account/link']) {
  assert.equal(access(100, route, token).statusCode, 403)
}
for (const behavior of [dist.DefaultCacheBehavior, ...dist.CacheBehaviors]) {
  assert.equal(behavior.FunctionAssociations[0].FunctionARN['Fn::GetAtt'][0], 'Gate')
  assert.equal(behavior.CachePolicyId, '4135ea2d-6df8-44a3-9df3-4b5a84be39ad')
}
assert.equal(Object.values(r.Site.Properties.PublicAccessBlockConfiguration).every(Boolean), true)
for (const route of [r.MainRoute, r.PdfRoute, r.HealthRoute]) {
  assert.equal(route.Properties.ApiKeyRequired, true)
  assert.equal(route.Properties.Integration.ResponseTransferMode, 'STREAM')
  assert.match(route.Properties.Integration.Uri['Fn::Sub'], /response-streaming-invocations$/)
}
for (const id of ['Api', 'Preview', 'Cleanup']) {
  const fn = r[id].Properties
  assert.equal(fn.Handler, 'server/lambda.' + id.toLowerCase())
  assert.equal(fn.Code.S3ObjectVersion.Ref, 'CodeVersion')
  const env = fn.Environment.Variables
  assert.ok(env.DATABASE_URL['Fn::Sub'].endsWith(':' + id.toLowerCase() + '}}'))
  assert.ok(!env.DIRECT_DATABASE_URL)
  if (id === 'Cleanup') assert.deepEqual(Object.keys(env).sort(), ['DATABASE_URL', 'NODE_ENV'])
  else assert.equal(env.ENABLE_BEDROCK, 'false')
  const policies = r[id + 'Role'].Properties.Policies
  assert.equal(policies.length, 1)
  assert.deepEqual(policies[0].PolicyDocument.Statement, [
    {
      Effect: 'Allow',
      Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
      Resource: { 'Fn::GetAtt': [id + 'Logs', 'Arn'] },
    },
  ])
}
console.log('Staging access, expiry, routing, identity and permission checks passed.')
