// Opt-in migration for the two existing stacks. Keep the private target
// generators available for recovery. A DNS record alone never enables signup.
import { writeFileSync } from 'node:fs'
import { target } from './target.mjs'
import { providers, socialTarget } from './social.mjs'

const sub = (value) => ({ 'Fn::Sub': value })
const ref = (Ref) => ({ Ref })
const hosts = { staging: 'stage.udbhavi.in', production: 'udbhavi.in' }
const csp = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data: blob:",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' blob:",
  'upgrade-insecure-requests',
].join('; ')

function headers(staging, worker) {
  const header = (Header, Value) => ({ Header, Value, Override: true })
  return {
    Type: 'AWS::CloudFront::ResponseHeadersPolicy',
    Properties: {
      ResponseHeadersPolicyConfig: {
        Name: sub('${AWS::StackName}-' + (worker ? 'ocr' : 'web')),
        SecurityHeadersConfig: {
          ContentTypeOptions: { Override: true },
          FrameOptions: { FrameOption: 'DENY', Override: true },
          ReferrerPolicy: { ReferrerPolicy: 'no-referrer', Override: true },
          StrictTransportSecurity: {
            AccessControlMaxAgeSec: 31536000,
            IncludeSubdomains: false,
            Preload: false,
            Override: true,
          },
          ContentSecurityPolicy: {
            ContentSecurityPolicy: worker
              ? "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"
              : csp,
            Override: true,
          },
        },
        CustomHeadersConfig: {
          Items: [
            header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'),
            header('Cross-Origin-Resource-Policy', 'same-origin'),
            ...(staging ? [header('X-Robots-Tag', 'noindex, nofollow, noarchive')] : []),
          ],
        },
      },
    },
  }
}

function gate(environment, open, social) {
  const extraRoutes = social
    ? ` &&
        !(r.method === 'POST' && (r.uri === '/api/auth/social' || r.uri === '/api/account/link')) &&
        !(r.method === 'GET' && ${JSON.stringify(providers.map((name) => '/api/auth/callback/' + name))}.indexOf(r.uri) >= 0)`
    : ''
  const host = hosts[environment]
  return sub(`var crypto = require('crypto');
function valid(field, digest) {
  return field && !field.multiValue && /^[a-f0-9]{64}$/.test(field.value) &&
    crypto.createHash('sha256').update(field.value).digest('hex') === digest;
}
function handler(event) {
  var r = event.request;
  var host = r.headers.host;
  var probe = r.headers['x-studio-stage'];
  var denied = {statusCode:403,headers:{'cache-control':{value:'no-store'}}};
  if ('\${AWS::StackName}' !== 'udbhavi-${environment}' || !host || host.multiValue) return denied;
  var name = host.value.toLowerCase();
  if (name !== '${host}') {
    if (name === 'www.udbhavi.in' && '${environment}' === 'production' &&
        !probe && (r.method === 'GET' || r.method === 'HEAD') && r.uri === '/')
      return {statusCode:308,headers:{location:{value:'https://udbhavi.in/'}}};
    if (!/^[a-z0-9]+\\.cloudfront\\.net$/.test(name) || !valid(probe, '\${GateDigest}')) return denied;
    if (!(r.method === 'GET' && ['/', '/health', '/api/session'].indexOf(r.uri) >= 0) &&
        !(r.method === 'POST' && r.uri === '/api/preview')) return denied;
    delete r.headers['x-studio-stage'];
    r.cookies = {};
    return r;
  }
  if (probe) return denied;
  ${
    open
      ? ''
      : `if (Date.now() >= \${ValidationExpires} || '\${ValidationDigest}' === '\${GateDigest}' ||
      !valid(r.cookies['__Host-studio.check'], '\${ValidationDigest}')) return denied;`
  }
  delete r.cookies['__Host-studio.check'];
  delete r.cookies['__Host-studio.stage'];
  if (r.uri.indexOf('/api/') === 0) {
    if (!/^\\/api\\/[a-zA-Z0-9_/-]+$/.test(r.uri)) return denied;
    if (/^\\/api\\/(auth|account\\/link)(\\/|$)/i.test(r.uri) &&
        !(r.method === 'POST' && (r.uri === '/api/auth/code' || r.uri === '/api/auth/verify'))${extraRoutes}) return denied;
    if (r.method !== 'GET') {
      var origin = r.headers.origin;
      if (!origin || origin.multiValue || origin.value !== 'https://${host}') return denied;
    }
  }
  return r;
}`)
}

// tls adds the aliases while the old private app is still running. verify
// requires a distinct, expiring operator cookie on the custom host. The
// open phase removes that check, after SES approval and a real sign-in rehearsal.
export function domainTarget(environment, phase) {
  if (!Object.hasOwn(hosts, environment) || !['tls', 'verify', 'open', 'social'].includes(phase))
    throw new Error('Specify staging or production and tls, verify, open or social')
  const staging = environment === 'staging'
  const host = hosts[environment]
  const template =
    staging && phase === 'tls'
      ? socialTarget(undefined, { email: true, bedrock: true })
      : structuredClone(target)
  const { Parameters: p, Resources: r, Outputs: outputs } = template
  p.CertificateId = { Type: 'String', AllowedPattern: '[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}' }
  const edge = r.Edge.Properties.DistributionConfig
  Object.assign(edge, {
    Aliases: staging ? [host] : [host, 'www.udbhavi.in'],
    HttpVersion: 'http2and3',
    IPV6Enabled: true,
    ViewerCertificate: {
      AcmCertificateArn: sub('arn:aws:acm:us-east-1:${AWS::AccountId}:certificate/${CertificateId}'),
      SslSupportMethod: 'sni-only',
      MinimumProtocolVersion: 'TLSv1.2_2025',
    },
  })
  r.WebHeaders = headers(staging, false)
  r.WorkerHeaders = headers(staging, true)
  const site = edge.DefaultCacheBehavior
  for (const behavior of [site, ...edge.CacheBehaviors])
    behavior.ResponseHeadersPolicyId = ref('WebHeaders')
  site.ViewerProtocolPolicy = 'redirect-to-https'
  edge.CacheBehaviors.push({
    ...site,
    PathPattern: '/reader/worker.min.js',
    ResponseHeadersPolicyId: ref('WorkerHeaders'),
  })
  if (phase === 'tls') {
    // Never accept the original gate cookie or probe on a new alias.
    const code = r.Gate.Properties.FunctionCode
    for (const branch of code['Fn::If']?.slice(1) ?? [code]) {
      branch['Fn::Sub'] = branch['Fn::Sub'].replace(
        'function handler(event) {',
        `function handler(event) {
  if (!/^[a-z0-9]+\\.cloudfront\\.net$/.test(event.request.headers.host.value)) return {statusCode:403};`,
      )
    }
    return template
  }
  delete p.Expires
  if (phase === 'verify') {
    p.ValidationDigest = { Type: 'String', AllowedPattern: '[a-f0-9]{64}' }
    p.ValidationExpires = { Type: 'String', AllowedPattern: '[1-9][0-9]{12}' }
  }
  const social = phase === 'social'
  template.Description =
    'Studio ' + (social ? 'social and ' : '') + 'email sign-in on ' + host + ' (' + phase + ')'
  r.Gate.Properties.FunctionConfig.Comment = template.Description
  r.Gate.Properties.FunctionCode = gate(environment, phase === 'open' || social, social)
  const origin = 'https://' + host
  outputs.PublicOrigin = { Value: origin }
  const sender = staging ? 'stage-login@udbhavi.in' : 'login@udbhavi.in'
  const daily = staging ? '20' : '100'
  for (const id of ['Api', 'Preview']) {
    const fn = r[id].Properties
    fn.Environment.Variables.PUBLIC_ORIGIN = origin
    fn.Description = id + ' ' + host + (id === 'Api' ? ' ' + sender + ' ' + daily : '')
  }
  Object.assign(r.Api.Properties.Environment.Variables, { SES_FROM: sender, AUTH_DAILY_EMAILS: daily })
  if (social) {
    p.SocialVersion = { Type: 'String', AllowedPattern: '[a-zA-Z0-9-]{32,64}' }
    const api = r.Api.Properties
    api.Description = sub(api.Description + ' social ${SocialVersion}')
    for (const provider of providers) {
      for (const field of ['CLIENT_ID', 'CLIENT_SECRET']) {
        const key = provider.toUpperCase() + '_' + field
        api.Environment.Variables[key] = sub(
          '{{resolve:secretsmanager:udbhavi-' +
            environment +
            '/social:SecretString:' +
            key +
            '::${SocialVersion}}}',
        )
      }
    }
  }
  r.SignInMail = {
    Type: 'AWS::IAM::Policy',
    Properties: {
      PolicyName: 'StudioEmailCodes',
      Roles: [ref('ApiRole')],
      PolicyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: 'ses:SendEmail',
            Resource: sub('arn:aws:ses:${AWS::Region}:${AWS::AccountId}:identity/udbhavi.in'),
            Condition: { StringEquals: { 'ses:FromAddress': sender } },
          },
        ],
      },
    },
  }
  return template
}

if (import.meta.main) {
  const [, , environment, phase, path] = process.argv
  writeFileSync(path, JSON.stringify(domainTarget(environment, phase), null, 2))
}
