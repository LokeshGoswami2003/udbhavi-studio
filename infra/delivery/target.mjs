// Bootstrap separately from routine releases. Both environments start private.
// Reuse the tested origins, auth restrictions, streaming integrations and roles.
import { writeFileSync } from 'node:fs'
import { template as synthetic } from '../staging/template.mjs'

const ref = (Ref) => ({ Ref })
const sub = (value) => ({ 'Fn::Sub': value })
const environment = { Type: 'String', AllowedValues: ['staging', 'production'] }
const versioned = {
  VersioningConfiguration: { Status: 'Enabled' },
  LifecycleConfiguration: {
    Rules: [{ Status: 'Enabled', NoncurrentVersionExpiration: { NoncurrentDays: 30 } }],
  },
}
export const storage = {
  AWSTemplateFormatVersion: '2010-09-09',
  Parameters: { Environment: environment },
  Resources: {
    Releases: {
      Type: 'AWS::S3::Bucket',
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
      Properties: {
        ...structuredClone(synthetic.Resources.Site.Properties),
        ...versioned,
        BucketName: sub('udbhavi-${Environment}-releases-${AWS::AccountId}'),
      },
    },
  },
  Outputs: { Bucket: { Value: ref('Releases') } },
}

export const target = structuredClone(synthetic)
target.Description = 'Private Studio delivery target. Create as udbhavi-staging or udbhavi-production.'
const { Parameters: p, Resources: r, Outputs: outputs } = target
delete p.CodeBucket
delete p.ScheduleEnd
p.SchemaDigest = { Type: 'String', AllowedPattern: '[a-f0-9]{64}' }
outputs.SchemaDigest = { Value: ref('SchemaDigest') }
Object.assign(r.Site.Properties, versioned, {
  BucketName: sub('${AWS::StackName}-site-${AWS::AccountId}'),
})
r.Site.DeletionPolicy = r.Site.UpdateReplacePolicy = 'Retain'
r.Gate.Properties.FunctionConfig.Comment = 'Private Studio release gate'
for (const id of ['Api', 'Preview', 'Cleanup']) {
  r[id].Properties.Code.S3Bucket = sub('${AWS::StackName}-releases-${AWS::AccountId}')
  r[id].Properties.Code.S3Key = 'bootstrap/lambda.zip'
  r[id + 'Logs'].Properties.RetentionInDays = 7
  r[id + 'Seed'] = {
    Type: 'AWS::Lambda::Version',
    Properties: { FunctionName: ref(id) },
    DeletionPolicy: 'Retain',
    UpdateReplacePolicy: 'Retain',
  }
  r[id + 'Live'] = {
    Type: 'AWS::Lambda::Alias',
    Properties: {
      Name: 'live',
      FunctionName: ref(id),
      FunctionVersion: { 'Fn::GetAtt': [id + 'Seed', 'Version'] },
    },
  }
}
for (const [method, id] of [
  ['MainRoute', 'Api'],
  ['HealthRoute', 'Api'],
  ['PdfRoute', 'Preview'],
]) {
  const uri = r[method].Properties.Integration.Uri
  uri['Fn::Sub'] = uri['Fn::Sub'].replace(id + '.Arn', id + 'Live')
  r[method + 'Permission'].Properties.FunctionName = ref(id + 'Live')
}
// Idle private databases can sleep between sweeps. Access checks enforce expiry.
r.ExpiryBatch.Properties.ScheduleExpression = 'rate(6 hours)'
delete r.ExpiryBatch.Properties.EndDate
r.ExpiryBatch.Properties.Target.Arn = ref('CleanupLive')
r.ScheduleRole.Properties.Policies[0].PolicyDocument.Statement[0].Resource = ref('CleanupLive')

if (import.meta.main) {
  const [, , kind, path] = process.argv
  if (!['storage', 'target'].includes(kind))
    throw new Error('Specify storage or target and an output path')
  writeFileSync(path, JSON.stringify(kind === 'storage' ? storage : target, null, 2))
}
