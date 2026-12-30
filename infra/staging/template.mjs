// Render a CREATE-only CloudFormation template. No credentials, AWS SDK or
// account identifiers are needed to inspect the complete resource graph.
import { writeFileSync } from 'node:fs'
const ref = (Ref) => ({ Ref })
const get = (name, key = 'Arn') => ({ 'Fn::GetAtt': [name, key] })
const sub = (value) => ({ 'Fn::Sub': value })
const stack = '${AWS::StackName}'
const region = '${AWS::Region}'
const account = '${AWS::AccountId}'
const resources = {}
function add(name, type, Properties, more = {}) {
  resources[name] = { Type: 'AWS::' + type, Properties, ...more }
  return ref(name)
}
const string = (AllowedPattern) => ({ Type: 'String', AllowedPattern })
const Parameters = {
  CodeBucket: string('udbhavi-stg-[a-f0-9]{7}-[a-f0-9]{16}'),
  CodeVersion: string('[a-zA-Z0-9._-]+'),
  GateDigest: string('[a-f0-9]{64}'),
  Expires: string('[0-9]{13}'),
  ScheduleEnd: string('[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z'),
}
// The runner creates this temporary secret before staging. CloudFormation
// resolves each field separately. No function can call Secrets Manager.
const secret = (field) =>
  sub('{{resolve:secretsmanager:' + stack + '/runtime:SecretString:' + field + '}}')
const api = add('Rest', 'ApiGateway::RestApi', {
  Name: ref('AWS::StackName'),
  EndpointConfiguration: { Types: ['REGIONAL'] },
})
const bucket = add('Site', 'S3::Bucket', {
  PublicAccessBlockConfiguration: {
    BlockPublicAcls: true,
    IgnorePublicAcls: true,
    BlockPublicPolicy: true,
    RestrictPublicBuckets: true,
  },
  OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] },
  BucketEncryption: {
    ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }],
  },
  LifecycleConfiguration: { Rules: [{ Status: 'Enabled', ExpirationInDays: 1 }] },
})
add('Oac', 'CloudFront::OriginAccessControl', {
  OriginAccessControlConfig: {
    Name: ref('AWS::StackName'),
    OriginAccessControlOriginType: 's3',
    SigningBehavior: 'always',
    SigningProtocol: 'sigv4',
  },
})
add('Gate', 'CloudFront::Function', {
  Name: sub(stack + '-gate'),
  AutoPublish: true,
  FunctionConfig: { Comment: 'Short-lived synthetic staging only', Runtime: 'cloudfront-js-2.0' },
  FunctionCode: sub(`var crypto = require('crypto');
function handler(event) {
  var r=event.request;
  var token=r.headers['x-studio-stage'];
  if (Date.now() >= ${'\${Expires}'} || !token || token.value.length !== 64 ||
      crypto.createHash('sha256').update(token.value).digest('hex') !== '${'\${GateDigest}'}' ||
      /^\\/api\\/(auth|account\\/link)(\\/|$)/i.test(r.uri))
    return {statusCode:403,headers:{'cache-control':{value:'no-store'}}};
  delete r.headers['x-studio-stage'];
  return r;
}`),
})
const viewer = {
  ViewerProtocolPolicy: 'https-only',
  CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
  FunctionAssociations: [{ EventType: 'viewer-request', FunctionARN: get('Gate', 'FunctionARN') }],
}
const forward = add('ApiHeaders', 'CloudFront::OriginRequestPolicy', {
  OriginRequestPolicyConfig: {
    Name: ref('AWS::StackName'),
    CookiesConfig: { CookieBehavior: 'all' },
    QueryStringsConfig: { QueryStringBehavior: 'all' },
    HeadersConfig: {
      HeaderBehavior: 'whitelist',
      Headers: [
        'CloudFront-Viewer-Address',
        'Origin',
        'Accept',
        'Content-Type',
        'Sec-Fetch-Site',
        'User-Agent',
      ],
    },
  },
})
const route = (PathPattern) => ({
  ...viewer,
  PathPattern,
  TargetOriginId: 'backend',
  OriginRequestPolicyId: forward,
  AllowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT', 'DELETE'],
})
const cdn = add('Edge', 'CloudFront::Distribution', {
  DistributionConfig: {
    Enabled: true,
    DefaultRootObject: 'index.html',
    Comment: ref('AWS::StackName'),
    HttpVersion: 'http2',
    ViewerCertificate: { CloudFrontDefaultCertificate: true },
    PriceClass: 'PriceClass_200',
    Origins: [
      {
        Id: 'site',
        DomainName: get('Site', 'RegionalDomainName'),
        OriginAccessControlId: ref('Oac'),
        S3OriginConfig: { OriginAccessIdentity: '' },
      },
      {
        Id: 'backend',
        DomainName: sub('${Rest}.execute-api.' + region + '.amazonaws.com'),
        OriginPath: '/test',
        CustomOriginConfig: {
          OriginProtocolPolicy: 'https-only',
          OriginSSLProtocols: ['TLSv1.2'],
          OriginReadTimeout: 60,
        },
        OriginCustomHeaders: [
          { HeaderName: 'X-Studio-Origin', HeaderValue: secret('origin') },
          { HeaderName: 'x-api-key', HeaderValue: secret('gateway') },
        ],
      },
    ],
    DefaultCacheBehavior: { ...viewer, TargetOriginId: 'site', Compress: true },
    CacheBehaviors: [route('/api/*'), route('/health')],
    CustomErrorResponses: [400, 403, 404, 500, 502, 503, 504].map((ErrorCode) => ({
      ErrorCode,
      ErrorCachingMinTTL: 0,
    })),
  },
})
add('SitePolicy', 'S3::BucketPolicy', {
  Bucket: bucket,
  PolicyDocument: {
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: { Service: 'cloudfront.amazonaws.com' },
        Action: 's3:GetObject',
        Resource: sub('${Site.Arn}/*'),
        Condition: {
          StringEquals: {
            'AWS:SourceArn': sub('arn:aws:cloudfront::' + account + ':distribution/${Edge}'),
          },
        },
      },
      {
        Effect: 'Deny',
        Principal: '*',
        Action: 's3:*',
        Resource: [get('Site'), sub('${Site.Arn}/*')],
        Condition: { Bool: { 'aws:SecureTransport': 'false' } },
      },
    ],
  },
})
function role(name, service, Action, Resource, Condition) {
  add(name, 'IAM::Role', {
    AssumeRolePolicyDocument: {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: { Service: service + '.amazonaws.com' },
          Action: 'sts:AssumeRole',
          Condition,
        },
      ],
    },
    Policies: [
      {
        PolicyName: 'Scoped',
        PolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action, Resource }] },
      },
    ],
  })
  return get(name)
}
const origin = sub('https://${Edge.DomainName}')
for (const [id, handler, memory, timeout] of [
  ['Api', 'api', 1024, 90],
  ['Preview', 'preview', 2048, 45],
  ['Cleanup', 'cleanup', 256, 30],
]) {
  const log = add(id + 'Logs', 'Logs::LogGroup', {
    LogGroupName: sub('/aws/lambda/' + stack + '-' + handler),
    RetentionInDays: 1,
  })
  const Role = role(
    id + 'Role',
    'lambda',
    ['logs:CreateLogStream', 'logs:PutLogEvents'],
    get(id + 'Logs'),
  )
  const Variables = { NODE_ENV: 'production', DATABASE_URL: secret(handler) }
  if (id !== 'Cleanup')
    Object.assign(Variables, {
      PUBLIC_ORIGIN: origin,
      STUDIO_ORIGIN_SECRET: secret('origin'),
      BETTER_AUTH_SECRET: secret('auth'),
      ENABLE_BEDROCK: 'false',
      STUDIO_LOCAL_MAIL: 'false',
      BEDROCK_REGION: 'ap-south-1',
    })
  // The normal server needs a configured provider. The reserved address is
  // inert, with no SES permission. The edge denies all public auth routes.
  if (id === 'Api')
    Object.assign(Variables, { SES_FROM: 'disabled@example.invalid', SES_REGION: ref('AWS::Region') })
  const fn = add(id, 'Lambda::Function', {
    FunctionName: sub(stack + '-' + handler),
    Handler: 'server/lambda.' + handler,
    Runtime: 'nodejs24.x',
    Architectures: ['x86_64'],
    MemorySize: memory,
    Timeout: timeout,
    Role,
    Environment: { Variables },
    LoggingConfig: { LogGroup: log },
    Code: { S3Bucket: ref('CodeBucket'), S3Key: 'lambda.zip', S3ObjectVersion: ref('CodeVersion') },
  })
  add(id + 'Errors', 'CloudWatch::Alarm', {
    Namespace: 'AWS/Lambda',
    MetricName: 'Errors',
    Statistic: 'Sum',
    Period: 60,
    EvaluationPeriods: 1,
    ComparisonOperator: 'GreaterThanThreshold',
    Threshold: 0,
    TreatMissingData: 'notBreaching',
    Dimensions: [{ Name: 'FunctionName', Value: fn }],
  })
}
const root = get('Rest', 'RootResourceId')
const resource = (name, PathPart, ParentId = root) =>
  add(name, 'ApiGateway::Resource', { RestApiId: api, ParentId, PathPart })
const prefix = resource('Prefix', 'api')
function method(id, part, verb, fn, path) {
  add(id + 'Permission', 'Lambda::Permission', {
    Action: 'lambda:InvokeFunction',
    Principal: 'apigateway.amazonaws.com',
    FunctionName: get(fn),
    SourceArn: sub(
      'arn:aws:execute-api:' +
        region +
        ':' +
        account +
        ':${Rest}/test/' +
        (verb === 'ANY' ? '*' : verb) +
        '/' +
        path,
    ),
  })
  add(id, 'ApiGateway::Method', {
    RestApiId: api,
    ResourceId: part,
    HttpMethod: verb,
    AuthorizationType: 'NONE',
    ApiKeyRequired: true,
    Integration: {
      Type: 'AWS_PROXY',
      IntegrationHttpMethod: 'POST',
      ResponseTransferMode: 'STREAM',
      TimeoutInMillis: 90000,
      Uri: sub(
        'arn:aws:apigateway:' +
          region +
          ':lambda:path/2021-11-15/functions/${' +
          fn +
          '.Arn}/response-streaming-invocations',
      ),
    },
  })
}
method('MainRoute', resource('Proxy', '{proxy+}', prefix), 'ANY', 'Api', 'api/*')
method('PdfRoute', resource('PreviewPath', 'preview', prefix), 'POST', 'Preview', 'api/preview')
method('HealthRoute', resource('HealthPath', 'health'), 'GET', 'Api', 'health')
const deployment = add(
  'Deployment',
  'ApiGateway::Deployment',
  { RestApiId: api },
  { DependsOn: ['MainRoute', 'PdfRoute', 'HealthRoute'] },
)
const stage = add('Stage', 'ApiGateway::Stage', {
  RestApiId: api,
  DeploymentId: deployment,
  StageName: 'test',
  MethodSettings: [
    {
      HttpMethod: '*',
      ResourcePath: '/*',
      ThrottlingBurstLimit: 6,
      ThrottlingRateLimit: 3,
      DataTraceEnabled: false,
      CachingEnabled: false,
    },
  ],
})
const key = add('GatewayKey', 'ApiGateway::ApiKey', { Enabled: true, Value: secret('gateway') })
const plan = add('Usage', 'ApiGateway::UsagePlan', {
  ApiStages: [{ ApiId: api, Stage: stage }],
  Quota: { Period: 'DAY', Limit: 500 },
  Throttle: { BurstLimit: 6, RateLimit: 3 },
})
add('AttachKey', 'ApiGateway::UsagePlanKey', { KeyId: key, KeyType: 'API_KEY', UsagePlanId: plan })
const scheduler = role('ScheduleRole', 'scheduler', 'lambda:InvokeFunction', get('Cleanup'), {
  StringEquals: { 'aws:SourceAccount': ref('AWS::AccountId') },
  ArnEquals: {
    'aws:SourceArn': sub('arn:aws:scheduler:' + region + ':' + account + ':schedule-group/default'),
  },
})
add('ExpiryBatch', 'Scheduler::Schedule', {
  FlexibleTimeWindow: { Mode: 'OFF' },
  ScheduleExpression: 'rate(30 minutes)',
  EndDate: ref('ScheduleEnd'),
  Target: {
    Arn: get('Cleanup'),
    RoleArn: scheduler,
    RetryPolicy: { MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 120 },
  },
})
export const template = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description: 'Private, synthetic Udbhavi staging only',
  Parameters,
  Resources: resources,
  Outputs: {
    Origin: { Value: origin },
    WebsiteBucket: { Value: bucket },
    Gateway: { Value: api },
    Distribution: { Value: cdn },
  },
}
if (import.meta.main) writeFileSync(process.argv[2], JSON.stringify(template, null, 2))
