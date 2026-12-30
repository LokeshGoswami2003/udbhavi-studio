import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { target } from './target.mjs'
import { browserCookie } from './staging-browser.mjs'
import { cookieName, providers, socialTarget } from './social.mjs'

const template = socialTarget()
const { Gate, Api } = template.Resources
const [gateCondition, gate, fallback] = Gate.Properties.FunctionCode['Fn::If']
const [apiCondition, { Variables: env }, original] = Api.Properties.Environment['Fn::If']
assert.equal(gateCondition, 'PrivateStaging')
assert.equal(apiCondition, gateCondition)
assert.deepEqual(template.Conditions.PrivateStaging, {
  'Fn::Equals': [{ Ref: 'AWS::StackName' }, 'udbhavi-staging'],
})
assert.deepEqual(fallback, target.Resources.Gate.Properties.FunctionCode)
assert.deepEqual(original, target.Resources.Api.Properties.Environment)
for (const [id, resource] of Object.entries(template.Resources)) {
  if (!['Gate', 'Api'].includes(id)) assert.deepEqual(resource, target.Resources[id])
}
assert.equal(env.ENABLE_BEDROCK, 'false')
assert.equal(env.STUDIO_LOCAL_MAIL, 'false')
assert.ok(!env.SES_FROM && !env.SES_REGION)
assert.throws(() => socialTarget(['other']))
assert.throws(() => socialTarget([]))
assert.throws(() => socialTarget(['google', 'google']))
assert.ok(!JSON.stringify(socialTarget(['google'])).includes('GITHUB_CLIENT_SECRET'))
for (const provider of providers) {
  for (const field of ['CLIENT_ID', 'CLIENT_SECRET']) {
    const name = provider.toUpperCase() + '_' + field
    assert.equal(
      env[name]['Fn::Sub'],
      '{{resolve:secretsmanager:udbhavi-staging/social:SecretString:' + name + '::${SocialVersion}}}',
    )
  }
}

const token = 'a'.repeat(64)
const probe = 'b'.repeat(64)
const hash = (value) => createHash('sha256').update(value).digest('hex')
const parameters = {
  BrowserDigest: hash(token),
  GateDigest: hash(probe),
  BrowserExpires: '1900000000000',
  Expires: '1900000001000',
}
const stack = {
  StackName: 'udbhavi-staging',
  Parameters: Object.entries(parameters).map(([ParameterKey, ParameterValue]) => ({
    ParameterKey,
    ParameterValue,
  })),
  Outputs: [{ OutputKey: 'Origin', OutputValue: 'https://fixture.cloudfront.net' }],
}
const now = Number(parameters.BrowserExpires) - 10000
const cookie = browserCookie(stack, token, now)
assert.equal(cookie.name, cookieName)
assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite === 'Lax')
assert.equal(cookie.expires, 1900000000)
assert.throws(() => browserCookie({ ...stack, StackName: 'udbhavi-production' }, token, now))
assert.throws(() => browserCookie(stack, probe, now))
assert.throws(() => browserCookie(stack, token, now + 10000))

const code = gate['Fn::Sub'].replace(/\$\{(\w+)\}/g, (_, key) => parameters[key])
function access(uri, method, value, header, time = now, source = code) {
  const request = {
    uri,
    method,
    headers: {},
    cookies: { session: { value: 'session' } },
    querystring: { state: { value: 'state' } },
  }
  if (value) request.cookies[cookieName] = typeof value === 'string' ? { value } : value
  if (header) request.headers['x-studio-stage'] = { value: header }
  return runInNewContext(source + ';handler({request})', {
    request,
    Date: { now: () => time },
    require: () => ({ createHash }),
  })
}
for (const [uri, method] of [
  ['/', 'GET'],
  ['/assets/app.js', 'GET'],
  ['/api/session', 'GET'],
  ['/api/auth/social', 'POST'],
  ['/api/account/link', 'POST'],
  ...providers.map((p) => ['/api/auth/callback/' + p, 'GET']),
]) {
  for (const credential of [
    undefined,
    probe,
    { value: token, multiValue: [{ value: token }, { value: probe }] },
  ])
    assert.equal(access(uri, method, credential).statusCode, 403)
  assert.equal(access(uri, method, token, probe).statusCode, 403)
  assert.equal(access(uri, method, token, undefined, now + 10000).statusCode, 403)
  const accepted = access(uri, method, token)
  assert.equal(accepted.uri, uri)
  assert.deepEqual(accepted.cookies, { session: { value: 'session' } })
  assert.equal(accepted.querystring.state.value, 'state')
  if (uri.includes('/auth/') || uri.endsWith('/link')) {
    assert.equal(access(uri, method, undefined, probe).statusCode, 403)
    assert.equal(access(uri, method === 'POST' ? 'GET' : 'POST', token).statusCode, 403)
  }
}
for (const uri of [
  '/api/auth/code',
  '/api/auth/verify',
  '/api/auth/callback/other',
  '/api/auth/social/',
  '/API/AUTH/SOCIAL',
]) {
  for (const method of ['POST', 'GET']) assert.equal(access(uri, method, token).statusCode, 403)
}
const health = access('/health', 'GET', undefined, probe, now + 10000)
assert.equal(health.uri, '/health')
assert.deepEqual(health.headers, {})
assert.equal(access('/health', 'GET', undefined, probe, now + 11000).statusCode, 403)
const mail = socialTarget(providers, { email: true }).Resources
assert.ok(!template.Resources.StagingMail)
for (const [id, resource] of Object.entries(template.Resources)) {
  if (!['Api', 'Gate'].includes(id)) assert.deepEqual(mail[id], resource)
}
const [condition, { Variables: vars }, originalEnv] = mail.Api.Properties.Environment['Fn::If']
assert.equal(condition, 'PrivateStaging')
assert.deepEqual(originalEnv, original)
assert.equal(vars.AUTH_DAILY_EMAILS, '10')
assert.deepEqual(vars.SES_REGION, { Ref: 'AWS::Region' })
assert.deepEqual(vars.STUDIO_OTP_RECIPIENT, vars.SES_FROM)
assert.equal(
  vars.SES_FROM['Fn::Sub'],
  '{{resolve:secretsmanager:udbhavi-staging/social:SecretString:SES_FROM::${SocialVersion}}}',
)
assert.notDeepEqual(mail.Api.Properties.Description, Api.Properties.Description)
assert.equal(mail.StagingMail.Condition, 'PrivateStaging')
const policy = mail.StagingMail.Properties
assert.deepEqual(policy.Roles, [{ Ref: 'ApiRole' }])
assert.deepEqual(policy.PolicyDocument.Statement, [
  {
    Effect: 'Allow',
    Action: 'ses:SendEmail',
    Resource: {
      'Fn::Sub':
        'arn:${AWS::Partition}:ses:${AWS::Region}:${AWS::AccountId}:identity/' +
        vars.SES_FROM['Fn::Sub'],
    },
    Condition: {
      StringEquals: { 'ses:FromAddress': vars.SES_FROM },
      'ForAllValues:StringEquals': { 'ses:Recipients': [vars.SES_FROM] },
      Null: { 'ses:Recipients': 'false' },
    },
  },
])
const [gateFlag, withMail, defaultGate] = mail.Gate.Properties.FunctionCode['Fn::If']
assert.equal(gateFlag, 'PrivateStaging')
assert.deepEqual(defaultGate, fallback)
const mailCode = withMail['Fn::Sub'].replace(/\$\{(\w+)\}/g, (_, key) => parameters[key])
for (const uri of ['/api/auth/code', '/api/auth/verify']) {
  assert.equal(access(uri, 'POST', token, undefined, now, mailCode).uri, uri)
  for (const [method, credential, header, time] of [
    ['POST', undefined],
    ['GET', token],
    ['POST', undefined, probe],
    ['POST', token, probe],
    ['POST', token, undefined, now + 10000],
  ])
    assert.equal(access(uri, method, credential, header, time, mailCode).statusCode, 403)
  assert.equal(access(uri + '/', 'POST', token, undefined, now, mailCode).statusCode, 403)
}
console.log(
  'Private staging browser, social callbacks, restricted email and probe isolation checks passed.',
)
