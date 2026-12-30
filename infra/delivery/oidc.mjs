// One account-wide provider. Reuse it when already present.
// No hosting resources, runtime credentials or administrative grants.
import { writeFileSync } from 'node:fs'

const issuer = 'token.actions.githubusercontent.com'
const sub = (value) => ({ 'Fn::Sub': value })
const account = '${AWS::AccountId}'
const resources = {
  Provider: {
    Type: 'AWS::IAM::OIDCProvider',
    Condition: 'CreateProvider',
    Properties: { Url: 'https://' + issuer, ClientIdList: ['sts.amazonaws.com'] },
  },
}
for (const env of ['staging', 'production']) {
  const name = 'udbhavi-' + env
  const fn = ['api', 'preview', 'cleanup'].map(
    (key) => 'arn:aws:lambda:ap-southeast-1:' + account + ':function:' + name + '-' + key,
  )
  const bucket = (kind) => 'arn:aws:s3:::' + name + '-' + kind + '-' + account
  const release = bucket('releases')
  const site = bucket('site')
  const allow = (Action, ...arns) => ({ Effect: 'Allow', Action, Resource: arns.map(sub) })
  resources[env === 'staging' ? 'Staging' : 'Production'] = {
    Type: 'AWS::IAM::Role',
    Properties: {
      RoleName: name + '-github',
      MaxSessionDuration: 3600,
      AssumeRolePolicyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: {
              Federated: {
                'Fn::If': [
                  'CreateProvider',
                  { Ref: 'Provider' },
                  sub('arn:aws:iam::' + account + ':oidc-provider/' + issuer),
                ],
              },
            },
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                [issuer + ':aud']: 'sts.amazonaws.com',
                [issuer + ':sub']: sub(
                  'repo:${Owner}@${OwnerId}/${Repository}@${RepositoryId}:environment:' + env,
                ),
                [issuer + ':ref']: 'refs/heads/main',
                [issuer + ':job_workflow_ref']: sub(
                  '${Owner}/${Repository}/.github/workflows/deploy.yml@refs/heads/main',
                ),
              },
            },
          },
        ],
      },
      Policies: [
        {
          PolicyName: 'Release',
          PolicyDocument: {
            Version: '2012-10-17',
            Statement: [
              allow(['s3:GetBucketVersioning'], site, release),
              allow(['s3:ListBucketVersions'], site),
              allow(['s3:GetObjectVersion', 's3:PutObject'], site + '/*'),
              allow(['s3:PutObject', 's3:GetObjectVersion', 's3:GetObject'], release + '/builds/*'),
              allow(
                ['lambda:UpdateFunctionCode', 'lambda:PublishVersion', 'lambda:ListVersionsByFunction'],
                ...fn,
              ),
              // Lambda authorizes alias management against the parent function.
              allow(['lambda:GetAlias', 'lambda:UpdateAlias'], ...fn),
              allow(
                ['cloudformation:DescribeStacks'],
                'arn:aws:cloudformation:ap-southeast-1:' + account + ':stack/' + name + '/*',
              ),
              allow(
                ['secretsmanager:GetSecretValue'],
                'arn:aws:secretsmanager:ap-southeast-1:' + account + ':secret:' + name + '/probe-??????',
              ),
            ],
          },
        },
      ],
    },
  }
}
const parameter = (AllowedPattern) => ({ Type: 'String', AllowedPattern })
export const template = {
  AWSTemplateFormatVersion: '2010-09-09',
  Parameters: {
    Owner: parameter('[a-zA-Z0-9-]+'),
    OwnerId: parameter('[0-9]+'),
    Repository: parameter('[a-zA-Z0-9_.-]+'),
    RepositoryId: parameter('[0-9]+'),
    ExistingProvider: { Type: 'String', AllowedValues: ['yes', 'no'] },
  },
  Conditions: { CreateProvider: { 'Fn::Equals': [{ Ref: 'ExistingProvider' }, 'no'] } },
  Resources: resources,
}
if (import.meta.main) writeFileSync(process.argv[2], JSON.stringify(template, null, 2))
