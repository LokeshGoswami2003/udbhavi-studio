// Optional overlay for the persistent staging stack only. Production and
// the disposable stack retain the original probe-only gate.
import { writeFileSync } from 'node:fs'
import { target } from './target.mjs'

export const cookieName = '__Host-studio.stage'
export const providers = ['google', 'github', 'linkedin']

// CloudFront separates cookies from request headers. Strip the private
// credential before the origin receives the session and OAuth state cookies.
// https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/functions-event-structure.html
const gate = (enabled) => `var crypto = require('crypto');
function valid(field, digest) {
  return field && !field.multiValue && /^[a-f0-9]{64}$/.test(field.value) &&
    crypto.createHash('sha256').update(field.value).digest('hex') === digest;
}
function handler(event) {
  var r = event.request;
  var probe = r.headers['x-studio-stage'];
  var cookie = r.cookies['${cookieName}'];
  var now = Date.now();
  var browser = !probe && now < \${BrowserExpires} && '\${BrowserDigest}' !== '\${GateDigest}' &&
    valid(cookie, '\${BrowserDigest}');
  var denied = {statusCode:403,headers:{'cache-control':{value:'no-store'}}};
  if (now >= \${Expires} || (!browser && (cookie || !valid(probe, '\${GateDigest}'))))
    return denied;
  if (/^\\/api\\/(auth|account\\/link)(\\/|$)/i.test(r.uri)) {
    if (!browser) return denied;
    var start = r.method === 'POST' && (r.uri === '/api/auth/social' || r.uri === '/api/account/link');
    var callback = r.method === 'GET' && /^\\/api\\/auth\\/callback\\/(${enabled.join('|')})$/.test(r.uri);
    if (!start && !callback) return denied;
  }
  delete r.headers['x-studio-stage'];
  delete r.cookies['${cookieName}'];
  return r;
}`

export function socialTarget(enabled = providers) {
  if (
    !enabled.length ||
    enabled.some((p) => !providers.includes(p)) ||
    new Set(enabled).size !== enabled.length
  )
    throw new Error('Choose distinct social providers')
  const template = structuredClone(target)
  const { Api, Gate } = template.Resources
  template.Conditions = {
    PrivateStaging: { 'Fn::Equals': [{ Ref: 'AWS::StackName' }, 'udbhavi-staging'] },
  }
  const staging = (yes, no) => ({ 'Fn::If': ['PrivateStaging', yes, no] })
  const parameter = (AllowedPattern) => ({ Type: 'String', AllowedPattern })
  Object.assign(template.Parameters, {
    BrowserDigest: parameter('[a-f0-9]{64}'),
    BrowserExpires: parameter('[1-9][0-9]{12}'),
    SocialVersion: parameter('[a-zA-Z0-9-]{32,64}'),
  })
  Gate.Properties.FunctionCode = staging({ 'Fn::Sub': gate(enabled) }, Gate.Properties.FunctionCode)
  const config = Api.Properties
  const variables = { ...config.Environment.Variables }
  delete variables.SES_FROM
  delete variables.SES_REGION
  for (const provider of enabled) {
    for (const field of ['CLIENT_ID', 'CLIENT_SECRET']) {
      const name = provider.toUpperCase() + '_' + field
      variables[name] = {
        'Fn::Sub':
          '{{resolve:secretsmanager:udbhavi-staging/social:SecretString:' +
          name +
          '::${SocialVersion}}}',
      }
    }
  }
  config.Environment = staging({ Variables: variables }, config.Environment)
  // The release job also compares the description for configuration-only changes.
  config.Description = staging(
    { 'Fn::Sub': 'Private staging ' + enabled.join(' ') + ' ${SocialVersion}' },
    { Ref: 'AWS::NoValue' },
  )
  return template
}

if (import.meta.main) {
  const [, , path, ...enabled] = process.argv
  writeFileSync(path, JSON.stringify(socialTarget(enabled.length ? enabled : providers), null, 2))
}
