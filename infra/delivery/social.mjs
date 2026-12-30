// Optional overlay for the persistent staging stack only. Production and
// the disposable stack retain the original probe-only gate.
import { writeFileSync } from 'node:fs'
import { target } from './target.mjs'
import policy from '../bedrock-runtime-policy.example.json' with { type: 'json' }
import { stagingBedrock } from '../../server/bedrock.ts'

export const cookieName = '__Host-studio.stage'
export const providers = ['google', 'github', 'linkedin']

// CloudFront separates cookies from request headers. Strip the private
// credential before the origin receives the session and OAuth state cookies.
// https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/functions-event-structure.html
const gate = (enabled, email) => `var crypto = require('crypto');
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
    var start = r.method === 'POST' && (r.uri === '/api/auth/social' || r.uri === '/api/account/link'${email ? " || r.uri === '/api/auth/code' || r.uri === '/api/auth/verify'" : ''});
    var callback = r.method === 'GET' && /^\\/api\\/auth\\/callback\\/(${enabled.join('|')})$/.test(r.uri);
    if (!start && !callback) return denied;
  }
  delete r.headers['x-studio-stage'];
  delete r.cookies['${cookieName}'];
  return r;
}`

export function socialTarget(enabled = providers, { email = false, bedrock = false } = {}) {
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
  Gate.Properties.FunctionCode = staging(
    { 'Fn::Sub': gate(enabled, email) },
    Gate.Properties.FunctionCode,
  )
  const config = Api.Properties
  const variables = { ...config.Environment.Variables }
  delete variables.SES_FROM
  delete variables.SES_REGION
  if (email) {
    // The sandbox identity is also the only allowed recipient. Pin it to the
    // same version as the social credentials so changing it triggers publication.
    const mailbox =
      '{{resolve:secretsmanager:udbhavi-staging/social:SecretString:SES_FROM::${SocialVersion}}}'
    const address = { 'Fn::Sub': mailbox }
    Object.assign(variables, {
      SES_FROM: address,
      SES_REGION: { Ref: 'AWS::Region' },
      STUDIO_OTP_RECIPIENT: address,
      AUTH_DAILY_EMAILS: '10',
    })
    template.Resources.StagingMail = {
      Type: 'AWS::IAM::Policy',
      Condition: 'PrivateStaging',
      Properties: {
        PolicyName: 'StagingSignIn',
        Roles: [{ Ref: 'ApiRole' }],
        PolicyDocument: {
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Action: 'ses:SendEmail',
              Resource: {
                'Fn::Sub':
                  'arn:${AWS::Partition}:ses:${AWS::Region}:${AWS::AccountId}:identity/' + mailbox,
              },
              Condition: {
                StringEquals: { 'ses:FromAddress': address },
                'ForAllValues:StringEquals': { 'ses:Recipients': [address] },
                Null: { 'ses:Recipients': 'false' },
              },
            },
          ],
        },
      },
    }
  }
  if (bedrock) {
    Object.assign(variables, stagingBedrock)
    const document = structuredClone(policy)
    const [profile, models] = document.Statement
    const scoped = (value) => ({ 'Fn::Sub': value.replace('ACCOUNT_ID', '${AWS::AccountId}') })
    profile.Resource = profile.Resource.map(scoped)
    const condition = models.Condition.ArnEquals
    condition['bedrock:InferenceProfileArn'] = scoped(condition['bedrock:InferenceProfileArn'])
    template.Resources.StagingBedrock = {
      Type: 'AWS::IAM::Policy',
      Condition: 'PrivateStaging',
      Properties: {
        PolicyName: 'StagingKimi',
        Roles: [{ Ref: 'ApiRole' }],
        PolicyDocument: document,
      },
    }
  }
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
    {
      'Fn::Sub':
        'Private staging ' + enabled.join(' ') + (email ? ' email' : '') +
        (bedrock ? ' ' + variables.AI_PRICE_REVISION + ' ' + variables.AI_DAILY_MICROS : '') +
        ' ${SocialVersion}',
    },
    { Ref: 'AWS::NoValue' },
  )
  return template
}

if (import.meta.main) {
  const [, , path, ...args] = process.argv
  const email = args.includes('--email')
  const bedrock = args.includes('--bedrock')
  const enabled = args.filter((arg) => arg !== '--email' && arg !== '--bedrock')
  const template = socialTarget(enabled.length ? enabled : providers, { email, bedrock })
  writeFileSync(path, JSON.stringify(template, null, 2))
}
