# Studio operations handbook

[Project status and next steps](ROLLOUT.md) · [Release from GitHub](DELIVERY.md#release-from-github) · [Private sign-in](AUTHENTICATION.md#private-staging-rehearsal) · [Release checklist](RELEASE-CHECKLIST.md)

## Where the project stands

31 December 2026 · See [custom domains and email sign-in](DOMAINS.md) for the Route 53 delegation, issued ACM certificate, delivery checks and rollback. The tables below document the private baseline before migration. A certificate or a successful deployment alone does not open registration.

30 December 2026 · Two persistent, private environments. The [editor](../README.md#building-with-the-coach) supports import, manual editing, version recovery, PDF preview and export without a model call. Private staging supports [one-inbox email codes](AUTHENTICATION.md#private-staging-email-codes) and [Kimi through Bedrock](DELIVERY.md#private-staging-bedrock). Use fictional résumé text only. Image review, real applicant uploads and public registration remain outside this test.

| Environment | Last verified release | Access and evidence |
| --- | --- | --- |
| Staging | [Stage only · 52800813945](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52800813945) at `53ff7d9`, all three live aliases on version 9 | [Sign-in results](AUTHENTICATION.md#staging-results) and [live AI checks](RELEASE-NOTES.md#private-staging-bedrock). The staging API alone has the Kimi grant. |
| Production | [First promotion · 52756126219](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52756126219) at `96591df`, all three live aliases on version 2 | Private probes only. No social providers. |

Each release above passed 22 synthetic HTTP checks plus a cleanup invocation. These were operator checks after delivery. The [merge run for PR #10](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52799179995) reached staging version 8 with AI off. The staging-only run published version 9 after the AWS update and skipped production. Two runs at one commit can have different artifacts and settings. Compare the run and manifest before promoting.

**Access deadlines.** The staging browser window expired at 17:27 UTC on 30 December 2026 (22:57 IST). It can be [renewed independently](AUTHENTICATION.md#renew-private-browser-access). Both environments deny all access through the gate from 12:32:31 UTC on 29 January 2027 unless extended. Decide whether to renew or retire the environments before then. Expiry leaves resources and charges in place.

## How requests reach the app

CloudFront checks access first. It serves the web client from private S3 and forwards API calls through API Gateway. The API Lambda handles sign-in, projects and chat. A separate Lambda renders the PDF. A schedule invokes cleanup every six hours. Each environment has a dedicated Neon Free PostgreSQL 17 project with separate pooled logins for the three workers. The operator verified four migration checksums in each project. [Architecture and routing](AWS-ROLLOUT.md#hosted-architecture) describe the individual paths.

GitHub Actions uses a short-lived role for the selected environment. The [delivery job](DELIVERY.md#what-ships) verifies the build, checks the recorded schema digest, stores a recovery manifest, moves the Lambda aliases, checks the API and publishes the website with HTML last. Runtime settings and sign-in credentials stay specific to each environment.

## What changes where

| Task | Where to act | What to verify |
| --- | --- | --- |
| Ship a code or docs change | Open a PR against protected `main`. Merge after the required, up-to-date `verify` check. | Every push to main starts [Release Studio](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/workflows/release.yml), including docs-only changes. Check the staging job and the served build. |
| Promote a tested build | Review the exact run and choose **Review deployments → production → Approve and deploy**. | Confirm main still points to the candidate. Approval promotes that run’s packages with production settings. The access gate stays closed to the public. |
| Test staging again | On main, choose **Run workflow** and leave the production option off. | This builds again. To promote a new candidate, request production review when starting the run and verify staging in that same run. |
| Test email codes | Follow the optional [one-inbox setup](AUTHENTICATION.md#private-staging-email-codes). | Verify the SES identity and the restricted API permission. Email is off in the default staging and production templates. |
| Change provider credentials, access, IAM or infrastructure | Use a temporary MFA-backed operator session and a reviewed CloudFormation change set. Keep secrets in Secrets Manager. | Check drift and compare against the [deployed template](DELIVERY.md#bootstrap-a-private-target-separately). Verify access denial, the intended configuration and live versions after the update. |
| Change SQL | Follow [PostgreSQL migration and recovery](POSTGRES.md#code-and-schema-work) separately for each environment. | Apply a backward-compatible migration, verify checksums and grants, then update the schema marker. CD stops on a mismatch. |
| Open to the public | Make a separate [launch decision](RELEASE-CHECKLIST.md). | Confirm privacy, recovery, capacity, pricing, support and provider readiness before changing the gate. |

## Rebuild or resume on another machine

1. Start with a clean checkout, Node 24.11+ in the 24.x series, PostgreSQL 17 for local tests, Python 3.11+, AWS CLI v2 and GitHub CLI. Follow [local setup](../README.md#run-locally). Keep personal SQLite files on the original machine. Use disposable data for CI.
2. Authenticate separately to GitHub and AWS. Verify the repository, protected branch, environment reviewers and intended AWS account. Use [Check AWS identity](../.github/workflows/identity.yml) for a role test without publishing. Production identity checks also require a review.
3. Inventory existing stacks, alarms, Lambda aliases, release and website buckets, gate deadlines, secret versions and Neon projects. Compare each alias with the last successful release manifest. CD changes the live versions after the initial stack creation. Investigate other drift before updating. Read errors mean the inventory is incomplete.
4. If the environment is missing, follow [trust setup](DELIVERY.md#configure-trust-once) and [target bootstrap](DELIVERY.md#bootstrap-a-private-target-separately). Restore only approved data using the [isolated recovery drill](POSTGRES.md#backup-and-recovery-drill). Keep staging and production credentials, databases, folders and releases separate.
5. Check access before using a test account. A normal browser gets 403. A private probe can check the site and API, but cannot sign in. Only staging has a [temporary browser gate](AUTHENTICATION.md#private-staging-rehearsal). Test with fictional résumé content. Keep the registration and login records private.

### Read-only deployment checks

Run in PowerShell from the repository with the intended operator profile. Start with staging. These commands print release status, expiry times in epoch milliseconds and the live version of each worker in API, preview and cleanup order. They omit secret values and Lambda environment variables.

~~~powershell
gh run list --workflow release.yml --limit 5 --json databaseId,headSha,status,conclusion,url
$target = 'udbhavi-staging'
$region = 'ap-southeast-1'
aws cloudformation describe-stacks --region $region --stack-name $target --query "Stacks[0].{status:StackStatus,deadlines:Parameters[?ParameterKey=='Expires'||ParameterKey=='BrowserExpires'].[ParameterKey,ParameterValue]}"
foreach ($worker in 'api','preview','cleanup') {
  aws lambda get-alias --region $region --function-name "$target-$worker" --name live --query '[Name,FunctionVersion]' --output text
}
~~~

## If a release fails

- **Build or staging failed.** Leave production alone. Check the failed job and the [promotion checks](DELIVERY.md#what-ships). Resolve an expired gate, schema mismatch or failed artifact check before retrying. A stale run needs a fresh candidate from main.
- **Traffic moved.** Check whether automatic rollback finished. If interrupted, pause competing releases and use the environment’s versioned `builds/<commit>/<run>/<attempt>/manifest.json`. Compare the previous and candidate aliases and website object versions. Restore compatible versions under operator control, with HTML last. Verify health, access denial, session behavior, saved edits and PDF output again.
- **Configuration or data problem.** Check the stack and secret version independently. An alias rollback cannot restore a CloudFront gate or reverse a migration. Preserve accepted writes. Follow the [database recovery drill](POSTGRES.md#backup-and-recovery-drill) and [incident procedure](PRIVACY.md#user-rights-and-incident-handling).
- **Unexpected spend or activity.** Restrict the affected feature and check alarms, logs, retained versions, provider usage and cleanup. The private infrastructure target is under US$5 per month for light use across both environments, excluding Bedrock. It is an estimate. Check actual spend before raising limits.

## How the deployment evolved

- **29 December.** The initial inventory and access cleanup predated hosting. Three unused service identities and an obsolete build cache were removed. The proposed EC2 and RDS roles were never the basis of the Lambda release.
- **30 December.** A [disposable rehearsal](TEMPORARY-STAGING.md) tested the Linux packages and teardown. GitHub branch protection and separate cloud roles followed. The first persistent release exposed an alias permission issue. The [corrected release and rollback drill](DELIVERY.md#earlier-staging-rehearsal) passed before the first production approval.
- **Current process.** Two persistent targets replaced the disposable test. Infrastructure, databases and public access remain operator decisions. The [release notes](RELEASE-NOTES.md) track changes to the application and deployment workflow.

## Private records and their repository equivalents

This handbook consolidates the reusable instructions from `%LOCALAPPDATA%\Udbhavi\Operations`. Keep the dated evidence and checksums there. The 29 December EC2/RDS proposal and subsequent SQLite status predate the current deployment. The active [Lambda templates](../infra/delivery/target.mjs) and [GitHub workflows](../.github/workflows/release.yml) supersede those drafts.

| Local material | Maintained guidance |
| --- | --- |
| `START-HERE.md`, `CURRENT-PLAN.md` and `REBUILD.md` | This handbook, [launch order](ROLLOUT.md#implementation-order) and [recovery](POSTGRES.md#backup-and-recovery-drill) |
| `IAM.md`, `github/README.md` and role drafts | [Access boundaries](ACCESS.md), [OIDC template](../infra/delivery/oidc.mjs) and [current branch and environment checks](DELIVERY.md#setup-status-on-30-december-2026) |
| Earlier audit, `CHANGES.md`, dated CI and release records | [Release history](RELEASE-NOTES.md), [verification](DELIVERY.md#setup-status-on-30-december-2026) and the read-only checks above. Historical inventory scripts covered a different region and can miss the active stacks. |
| `RELEASE-TEMPLATE.md` | [Private change record](RELEASE-CHECKLIST.md) for deployments, migrations, rollback and incidents |

Preserve the private originals and their integrity manifests. Store a protected backup separately and test retrieval before relying on it. On a replacement machine, restrict access, verify the backup against the protected manifest and sign in again. Keep account inventories, operator identities, raw logs, OAuth downloads, database exports, browser credentials and recovery material outside Git and CI artifacts. Record only references to credentials in the private release record.
