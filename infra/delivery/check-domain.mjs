import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { domainTarget } from './domain.mjs'
import { target } from './target.mjs'
import { socialTarget } from './social.mjs'

const token = 'a'.repeat(64)
const cookie = 'b'.repeat(64)
const digest = (v) => createHash('sha256').update(v).digest('hex')
const privateHost = 'fixture.cloudfront.net'
assert.throws(() => domainTarget('development', 'open'))
assert.throws(() => domainTarget('production', 'yes'))

for (const env of ['staging', 'production']) {
  const staging = env === 'staging'
  const host = staging ? 'stage.udbhavi.in' : 'udbhavi.in'
  const origin = 'https://' + host
  const baseline = staging ? socialTarget(undefined, { email: true, bedrock: true }) : target
  const params = {
    'AWS::StackName': 'udbhavi-' + env,
    GateDigest: digest(token),
    ValidationDigest: digest(cookie),
    ValidationExpires: 1900000000000,
    Expires: 1900000000000,
    BrowserExpires: 1900000000000,
    BrowserDigest: digest(cookie),
  }
  for (const phase of ['tls', 'verify', 'open', 'social']) {
    const template = domainTarget(env, phase)
    const r = template.Resources
    const edge = r.Edge.Properties.DistributionConfig
    const code = r.Gate.Properties.FunctionCode
    const fn = (code['Fn::If']?.[1] ?? code)['Fn::Sub']
    function request(
      uri,
      {
        name = host,
        method = 'GET',
        from = origin,
        probe,
        pass,
        expired = false,
        stack = params['AWS::StackName'],
      } = {},
    ) {
      const headers = { host: { value: name }, origin: { value: from } }
      if (probe) headers['x-studio-stage'] = { value: probe }
      const cookies = { session: { value: 'kept' } }
      if (pass) cookies['__Host-studio.check'] = { value: pass }
      const values = { ...params, 'AWS::StackName': stack }
      const source = fn.replace(/\$\{([\w:]+)\}/g, (_, key) => {
        assert.ok(key in values)
        return values[key]
      })
      return runInNewContext(source + ';handler({request})', {
        request: { uri, method, headers, cookies },
        Date: { now: () => (expired ? 1900000000000 : 1899999999999) },
        require: () => ({ createHash }),
      })
    }
    assert.deepEqual(edge.Aliases, staging ? [host] : [host, 'www.udbhavi.in'])
    assert.equal(edge.ViewerCertificate.MinimumProtocolVersion, 'TLSv1.2_2025')
    assert.equal(edge.DefaultCacheBehavior.ViewerProtocolPolicy, 'redirect-to-https')
    assert.ok(
      edge.CacheBehaviors.filter((b) => b.TargetOriginId === 'backend').every(
        (b) => b.ViewerProtocolPolicy === 'https-only' && b.ResponseHeadersPolicyId.Ref === 'WebHeaders',
      ),
    )
    assert.deepEqual(edge.Origins, baseline.Resources.Edge.Properties.DistributionConfig.Origins)
    assert.equal(
      edge.CacheBehaviors.find((b) => b.PathPattern === '/reader/worker.min.js').ResponseHeadersPolicyId
        .Ref,
      'WorkerHeaders',
    )
    const web = r.WebHeaders.Properties.ResponseHeadersPolicyConfig
    assert.equal(
      web.CustomHeadersConfig.Items.some((h) => h.Header === 'X-Robots-Tag'),
      staging,
    )
    assert.ok(
      !web.SecurityHeadersConfig.ContentSecurityPolicy.ContentSecurityPolicy.includes('unsafe-eval'),
    )
    assert.equal(request('/', { name: privateHost }).statusCode, 403)
    assert.equal(request('/', { name: privateHost, probe: token }).uri, '/')
    assert.equal(request('/', { probe: token }).statusCode, 403)
    if (phase === 'tls') {
      assert.equal(request('/').statusCode, 403)
      for (const [id, resource] of Object.entries(baseline.Resources)) {
        if (!['Gate', 'Edge'].includes(id)) assert.deepEqual(r[id], resource)
      }
      continue
    }
    const vars = r.Api.Properties.Environment.Variables
    assert.equal(vars.PUBLIC_ORIGIN, origin)
    assert.equal(r.Preview.Properties.Environment.Variables.PUBLIC_ORIGIN, origin)
    assert.equal(vars.ENABLE_BEDROCK, 'false')
    const social = phase === 'social'
    if (social) {
      const original = domainTarget(env, 'open').Resources
      for (const key of Object.keys(r))
        if (!['Api', 'Gate'].includes(key)) assert.deepEqual(r[key], original[key])
      assert.ok(r.Api.Properties.Description['Fn::Sub'].includes('${SocialVersion}'))
      for (const provider of ['google', 'github', 'linkedin']) {
        for (const field of ['CLIENT_ID', 'CLIENT_SECRET']) {
          const key = provider.toUpperCase() + '_' + field
          assert.equal(
            vars[key]['Fn::Sub'],
            '{{resolve:secretsmanager:udbhavi-' +
              env +
              '/social:SecretString:' +
              key +
              '::${SocialVersion}}}',
          )
        }
      }
    } else assert.ok(!JSON.stringify(template).includes('/social:'))
    assert.ok(!r.StagingMail && !r.StagingBedrock)
    assert.equal(
      r.SignInMail.Properties.PolicyDocument.Statement[0].Condition.StringEquals['ses:FromAddress'],
      vars.SES_FROM,
    )
    assert.deepEqual(r.SignInMail.Properties.Roles, [{ Ref: 'ApiRole' }])
    assert.equal(request('/', { name: 'www.udbhavi.in' }).statusCode, staging ? 403 : 308)
    assert.equal(request('/', { stack: 'unrelated', pass: cookie }).statusCode, 403)
    assert.equal(request('/api/account/export', { name: privateHost, probe: token }).statusCode, 403)
    const health = request('/api/session', { name: privateHost, probe: token })
    assert.equal(Object.keys(health.cookies).length, 0)
    assert.ok(!health.headers['x-studio-stage'])
    if (phase === 'verify') {
      assert.equal(request('/').statusCode, 403)
      assert.equal(request('/', { pass: token }).statusCode, 403)
      assert.equal(request('/', { pass: cookie, expired: true }).statusCode, 403)
    } else assert.equal(request('/', { expired: true }).uri, '/')
    const pass = phase === 'verify' ? cookie : undefined
    const post = { method: 'POST', pass }
    for (const path of ['/api/auth/code', '/api/auth/verify', '/api/preview']) {
      const result = request(path, post)
      assert.equal(result.uri, path)
      assert.deepEqual(Object.keys(result.cookies), ['session'])
      assert.equal(request(path, { ...post, from: 'https://other.udbhavi.in' }).statusCode, 403)
    }
    for (const path of ['/api/auth/social', '/api/account/link']) {
      assert.equal(request(path, post).uri === path, social)
      assert.equal(request(path, { pass }).statusCode, 403)
      assert.equal(request(path, { ...post, from: 'https://other.udbhavi.in' }).statusCode, 403)
    }
    for (const provider of ['google', 'github', 'linkedin']) {
      const path = '/api/auth/callback/' + provider
      assert.equal(request(path, { pass }).uri === path, social)
      assert.equal(request(path, post).statusCode, 403)
      assert.equal(request(path, { name: privateHost, probe: token }).statusCode, 403)
    }
    for (const path of ['/api/auth/callback/unknown', '/api/auth/callback/google/', '/api/auth/session'])
      assert.equal(request(path, { pass }).statusCode, 403)
    for (const path of ['/api/auth/code/', '/api/auth/verify/', '/api/auth/callback/google'])
      assert.equal(request(path, post).statusCode, 403)
  }
}
console.log('Domain, HTTPS, operator access, email and public gate checks passed.')
