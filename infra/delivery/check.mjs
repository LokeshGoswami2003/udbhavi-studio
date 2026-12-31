import assert from 'node:assert/strict'
import './check-social.mjs'
import './check-domain.mjs'
import { template } from './oidc.mjs'
import { storage, target } from './target.mjs'
import { template as synthetic } from '../staging/template.mjs'

const issuer = 'token.actions.githubusercontent.com:'
for (const env of ['Staging', 'Production']) {
  const role = template.Resources[env].Properties
  const [trust] = role.AssumeRolePolicyDocument.Statement
  const condition = trust.Condition.StringEquals
  assert.equal(trust.Action, 'sts:AssumeRoleWithWebIdentity')
  assert.equal(condition[issuer + 'ref'], 'refs/heads/main')
  assert.equal(condition[issuer + 'aud'], 'sts.amazonaws.com')
  assert.equal(
    condition[issuer + 'sub']['Fn::Sub'],
    'repo:${Owner}@${OwnerId}/${Repository}@${RepositoryId}:environment:' + env.toLowerCase(),
  )
  assert.equal(
    condition[issuer + 'job_workflow_ref']['Fn::Sub'],
    '${Owner}/${Repository}/.github/workflows/deploy.yml@refs/heads/main',
  )
  const statements = role.Policies[0].PolicyDocument.Statement
  for (const action of ['lambda:GetAlias', 'lambda:UpdateAlias']) {
    const resources = statements.filter((s) => s.Action.includes(action)).flatMap((s) => s.Resource)
    assert.deepEqual(
      resources.map((r) => r['Fn::Sub']).sort(),
      ['api', 'cleanup', 'preview'].map(
        (fn) =>
          'arn:aws:lambda:ap-southeast-1:${AWS::AccountId}:function:udbhavi-' +
          env.toLowerCase() +
          '-' +
          fn,
      ),
    )
  }
  for (const statement of statements) {
    for (const action of statement.Action) {
      assert.ok(!/\*|Delete|iam:|ssm:|Create|UpdateFunctionConfiguration/.test(action))
    }
    for (const resource of statement.Resource) {
      const arn = resource['Fn::Sub']
      assert.ok(
        arn.includes('udbhavi-' + env.toLowerCase() + '-') ||
          arn.endsWith('udbhavi-' + env.toLowerCase() + '/*') ||
          arn.endsWith('udbhavi-' + env.toLowerCase() + '/probe-??????'),
      )
      if (statement.Action.includes('secretsmanager:GetSecretValue'))
        assert.ok(arn.endsWith('/probe-??????'))
    }
  }
}
const r = target.Resources
for (const bucket of [storage.Resources.Releases, r.Site]) {
  assert.equal(bucket.DeletionPolicy, 'Retain')
  assert.equal(bucket.Properties.VersioningConfiguration.Status, 'Enabled')
  assert.ok(Object.values(bucket.Properties.PublicAccessBlockConfiguration).every(Boolean))
  assert.ok(!bucket.Properties.LifecycleConfiguration.Rules[0].ExpirationInDays)
}
for (const [method, fn] of [
  ['PdfRoute', 'PreviewLive'],
  ['MainRoute', 'ApiLive'],
  ['HealthRoute', 'ApiLive'],
]) {
  assert.equal(r[method + 'Permission'].Properties.FunctionName.Ref, fn)
  assert.ok(r[method].Properties.Integration.Uri['Fn::Sub'].includes('${' + fn + '}'))
}
assert.equal(r.ExpiryBatch.Properties.ScheduleExpression, 'rate(6 hours)')
assert.equal(r.ExpiryBatch.Properties.Target.Arn.Ref, 'CleanupLive')
assert.equal(
  r.ScheduleRole.Properties.Policies[0].PolicyDocument.Statement[0].Resource.Ref,
  'CleanupLive',
)
for (const id of ['Api', 'Preview', 'Cleanup']) {
  assert.equal(r[id + 'Live'].Properties.Name, 'live')
  assert.deepEqual(r[id].Properties.Environment, synthetic.Resources[id].Properties.Environment)
}
assert.equal(synthetic.Resources.Site.Properties.LifecycleConfiguration.Rules[0].ExpirationInDays, 1)
assert.equal(synthetic.Resources.ExpiryBatch.Properties.EndDate.Ref, 'ScheduleEnd')
assert.equal(
  r.Gate.Properties.FunctionCode['Fn::Sub'],
  synthetic.Resources.Gate.Properties.FunctionCode['Fn::Sub'],
)
console.log('OIDC, delivery targets, rollback storage and traffic routing checks passed.')
