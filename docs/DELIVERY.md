# GitHub Actions delivery to Lambda

[Current environments and recovery](OPERATIONS.md) · [Sign-in evidence](AUTHENTICATION.md#staging-results) · [Launch order](ROLLOUT.md#implementation-order)

## Release from GitHub

1. Merge a verified PR into protected `main`. Each push starts [Release Studio](../.github/workflows/release.yml), runs [CI](../.github/workflows/ci.yml) once and automatically deploys the successful build to private staging. Pull requests run CI alone.
2. Open **Actions → [Release Studio](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/workflows/release.yml)** and select the run for the latest commit. Check the build, staging results and package hashes. A failed build or staging job blocks production.
3. To promote that build, the owner selects **Review deployments → production → Approve and deploy** in the same run. Reject the request to leave production unchanged. If main advances, use the newer run. If the artifacts expire, create a fresh run.
4. For a retry without another merge, the owner can choose **Run workflow** on `main`. This defaults to staging only. Select **Offer production approval after staging succeeds** to include the production review. Review the [release checklist](RELEASE-CHECKLIST.md) before opening public access.

**Private access.** Both sites return HTTP 403 to ordinary visitors. Each environment has its own probe header for deployment checks. A probe cannot use sign-in or account linking. Only staging accepts a separate [expiring browser cookie](AUTHENTICATION.md#renew-private-browser-access) for the operator. Production approval keeps the gate in place. Production keeps mail and inference off. Use fictional résumé content.

## Setup status on 30 December 2026

Protected main requires a pull request and a successful, up-to-date GitHub Actions `verify` check. Both GitHub environments accept only protected main. Production requires the owner's approval. Temporary AWS sessions passed the staging and production identity checks. Their trust policies matched the expected repository ID, workflow, branch and environment. Negative cases were checked by policy comparison. Run **Actions → [Check AWS identity](../.github/workflows/identity.yml)** for a fresh identity-only check. This skips all uploads and promotions.

### Private staging Bedrock

Deploy the reviewed code to private staging first. A merge alone leaves the current inference setting unchanged. The API uses its Lambda role. The browser receives no AWS keys. Production, preview, cleanup and the release roles have no model grant.

1. Check the [model card and Standard rates](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-moonshot-ai-kimi-k3-1-highspeed.html), current inference profile destinations, default project, [retention](PRIVACY.md) and invocation logging. Use fictional text only. Keep image review off.
2. Generate the staging template with `node infra/delivery/social.mjs staging.json --email --bedrock`. Keep the current provider list, pinned secret version, gate parameters and expiry. With a temporary MFA session, compare the live template, aliases and drift. Expect only API environment and description changes plus the staging API role’s [Kimi permission](../infra/bedrock-runtime-policy.example.json). Reject replacements and unrelated changes.
3. Apply the reviewed change set and publish through [Release Studio](#release-from-github) with production review off. Verify the live API configuration and private gate. For the synthetic smoke check pass `expect_bedrock=True` to [smoke](../infra/staging/probe.py). This check alone sends no inference requests. Separately test one streamed reply, replay the same turn ID, check stop and verify the usage receipts. Do not put prompts, answers, sessions or credentials in release records.
4. To disable inference, remove only `--bedrock`, review the inverse changes and publish to staging again. Removing the policy also stops calls from older versions once IAM propagates. Verify that the role has lost the grant, the signed-in session reports AI off and editing and preview still work.

The [staging settings](../server/bedrock.ts) reserve US$0.25 per provider attempt, including retries and cancelled requests that reached the ledger. The shared allowance is twenty attempts per UTC day (US$5 reserved). The personal limit remains ten turns. These are application limits. AWS charges actual usage separately from the infrastructure estimate. At 30 December 2026 the India Standard rate was US$4.40 per million input tokens and US$22 per million output tokens. The planning allowance uses US$5.50 per million input tokens, 23 KiB of UTF-8 prompt text plus 1 KiB for framing at one token per byte, and 4,608 output tokens (about US$0.237). This estimates cost without an exact tokenizer. Check provider usage before increasing the limits or changing models. Oversized prompts are rejected before a reservation.

### Private social sign-in on staging

[PR #8](https://github.com/LokeshGoswami2003/udbhavi-studio/pull/8) passed CI and merged as `d97b852`. The [push run](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52781927803) deployed version 4 to staging. A separate operator update changed the CloudFront gate and API configuration. The [staging-only run](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52783505233) then deployed version 5, passed the post-release checks and skipped production. See the [environment record](OPERATIONS.md#where-the-project-stands) and [provider checks](AUTHENTICATION.md#staging-results).

### First production promotion

[Release Studio run 52756126219](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52756126219) built `96591df` on a push to `main`. Staging deployed automatically. After the owner approved production in GitHub, the same build reached private production. All three jobs succeeded.

| Verification | Result |
| --- | --- |
| Linux CI | 58 Node tests and 22 Playwright scenarios passed. The production dependency audit reported zero known vulnerabilities. |
| Live packages | Both environments matched the verified Lambda package, site and schema checksums. The served HTML and four linked JavaScript and CSS assets matched across environments. |
| Operator checks after deployment | Each environment passed 22 synthetic HTTP checks and a separate cleanup invocation. Checks covered private access, direct gateway denial, PDF rendering, save and reload, stale writes (409), cross-account access (404) and logout. |

The full synthetic suite ran separately from the workflow’s built-in promotion checks. Only staging underwent a live rollback drill.

**Access deadline.** Both private gates were configured to expire on **29 January 2027 at 12:32:31 UTC**. Before then, review whether to extend access or retire the targets. Expiry blocks even authorized probes. It leaves resources, scheduled cleanup and potential charges in place. Check the deployed expiry before each release.

### Earlier staging rehearsal

Both private targets passed the access checks. The first staging attempt stopped at `GetAlias` before traffic switched. After correcting the roles, [the retry](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52753120691/attempts/2) deployed `b2f3d5b`. An operator restored all three original Lambda aliases and the maintenance page, verified them, then restored the candidate. All 22 synthetic HTTP checks and the cleanup invocation passed. The operator canceled that run’s production review before the first continuous delivery run.

## What ships

1. The read-only build runs PostgreSQL tests, browser tests, release scanning, dependency audit and Lambda packaging. It outputs the commit, run ID, both package digests and the normalized SQL digest. Both artifacts expire after seven days.
2. The [delivery job](../.github/workflows/deploy.yml) accepts pushes to protected main and owner-initiated releases there. Both environments receive the same build manifest. Each job checks that the commit still heads main before obtaining credentials. Production also checks that GitHub recorded the owner's approval.
3. Each environment serializes promotions. The job verifies both packages against the build output, obtains a 30-minute AWS session over OIDC and verifies the account and role. It uses the same GitHub artifacts in each environment. No application dependencies are installed with release permissions.
4. [Promotion](../infra/delivery/release.py) checks the target stack, schema marker, private gate, versioned buckets, API, anonymous session, denied preview and current site. It stores the packages and recovery manifest in versioned S3 under `builds/<commit>/<run>/<attempt>/`. It publishes or reuses versions for the three functions, updates changed live aliases using revision checks, tests the API, uploads assets with checksums and writes the HTML entry point last. It verifies the live aliases and the served HTML digest. These checks do not exercise actual login, inference or email.
5. On a handled cutover failure the job restores prior aliases and previous versions of overwritten files, probes again and fails the run. A first release creates a private maintenance page for recovery. New unreferenced files can remain. There is no automatic database reversal. A forced runner termination, lost credentials or service outage can interrupt recovery. Stop releases, inspect the saved manifest, restore the recorded aliases and S3 object versions with the operator role, then verify the endpoint before resuming. Never automatically reverse acknowledged edits.

## Configuration changes between releases

A merge deploys packages into the existing infrastructure. GitHub Actions does not apply CloudFormation templates, copy OAuth credentials, run SQL or change public access. The staging [social template](../infra/delivery/social.mjs) pins a Secrets Manager version and includes it and the provider list in the API description. A stack update changes the unpublished API configuration. The live alias stays on its published version until promotion.

When the ZIP digest is unchanged, [release.py](../infra/delivery/release.py) also compares the latest and published descriptions. A changed description triggers publication with code and revision checks. An unrelated settings change without a description change can reuse an old version. Verify the configuration on the live alias after deployment. Renewing just the browser gate does not require publishing API code.

## Configure trust once

The repository above already has this setup. Use the read-only plan to inspect it. Reserve the create step for a new installation.

Use Node 24, Python 3.11+, GitHub CLI with repository administration and AWS CLI v2. Run from the repository root. Use the intended personal repository and an MFA-backed operator session. Inspect the [IAM template](../infra/delivery/oidc.mjs) before granting access.

~~~sh
python -B infra/delivery/bootstrap.py OWNER/REPO
node infra/delivery/oidc.mjs oidc.json
cfn-lint -r ap-southeast-1 -t oidc.json
~~~

The first command is a read-only plan. After approval, supply the temporary AWS credentials through the process environment and add `--apply-account ACCOUNT_ID` to the Python command. It verifies the immutable GitHub subject and main rules, creates missing main-only environments, requires an owner review in production and sets each environment's nonsecret `AWS_ACCOUNT_ID`. It creates the named IAM stack once in Singapore. It reuses an existing provider with the STS audience. It refuses to replace an existing stack. Handle future changes through reviewed change sets, preserving provider ownership.

The role requires the exact [immutable repository subject](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws), environment, protected main ref and reusable workflow path. GitHub checks branch protection. AWS checks the literal ref. Keep release workflow and IAM changes under careful review. Anyone able to publish Lambda code can affect data that the runtime can access. The release roles cannot pass IAM roles, change function settings or directly read the runtime secret. They can read the dedicated private probe token. Treat deployment permissions as privileged.

Lambda checks [GetAlias and UpdateAlias](https://docs.aws.amazon.com/service-authorization/latest/reference/list_awslambda.html) against the parent function ARN. Each role can manage aliases on its own API, preview and cleanup functions. The release script targets only `live`. Keep unrelated functions and aliases outside these targets.

## Bootstrap a private target separately

The [target generator](../infra/delivery/target.mjs) reuses the synthetic gate and API routing. It creates a private validation environment even when named production. It keeps public auth, email and inference disabled. **This is not a public launch template.** The disposable staging stack has a different lifetime and cannot receive these releases. Only provision persistent resources with explicit cost, access, retention and teardown approval.

~~~sh
node infra/delivery/target.mjs storage storage.json
node infra/delivery/target.mjs target target.json
cfn-lint -r ap-southeast-1 -t storage.json target.json
~~~

- For each approved environment in Singapore, create a separate storage stack with `Environment` equal to `staging` or `production`. Upload the verified seed ZIP to `bootstrap/lambda.zip` in the output bucket and retain its version ID.
- Prepare a dedicated database, run reviewed compatible [migrations and grants](POSTGRES.md) as the migrator and verify the recorded checksums. Supply the SHA-256 of the canonical SQL checksum map from the verified candidate as `SchemaDigest`. The marker records operator verification. The release job cannot inspect or change the database. On a migration change, pause until the compatible migration is applied and the marker updated.
- Create a Secrets Manager JSON record named `udbhavi-ENV/runtime` with distinct pooled logins in `api`, `preview` and `cleanup` and independent random 32-byte hex values in `auth`, `gateway` and `origin`. Keep the direct connection separate. Use a separate random 32-byte hex string as the entire `udbhavi-ENV/probe` secret. Only its lowercase SHA-256 hex digest is passed as `GateDigest`. Never paste values into a workflow, terminal history or repository.
- Create the target stack named exactly `udbhavi-ENV` with `CodeVersion`, `SchemaDigest`, `GateDigest` and `Expires` (13-digit UTC epoch milliseconds). Check the expiry before each rollout. The gate expires independently of hosting charges. It does not delete resources. The cleanup schedule removes expired application records only. Buckets and published versions require deliberate retention management. Review drift before updating the baseline stack because normal promotions manage live aliases and code directly.
- Validate with private synthetic accounts, test rollback and recovery, and complete [hosted readiness](AWS-ROLLOUT.md) before considering public access. Start with staging. To pause releases, disable **Release Studio** under Actions, review jobs in progress and reject outstanding production requests. The private cleanup schedule runs every six hours. Expiry checks still run on access. To revoke access, remove the release roles and review other consumers before removing a shared OIDC provider.

## Offline verification

~~~sh
node infra/staging/check.mjs
node infra/delivery/check.mjs
python -B -m unittest discover -s infra/delivery
actionlint
~~~

The tests exercise role isolation, migration mismatch, artifact integrity, release ordering, failed alias changes, failed uploads, first deployment and recovery. They use fixtures. A successful local suite or PR check cannot establish that AWS accepted a GitHub token or that live rollback works.
