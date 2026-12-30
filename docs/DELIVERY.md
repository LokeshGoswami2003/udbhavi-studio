# GitHub Actions delivery to Lambda

[CI](../.github/workflows/ci.yml) verifies pull requests and builds Linux packages on protected main. [Delivery](../.github/workflows/deploy.yml) runs as a reusable workflow. A merge alone creates no infrastructure. The two release switches default to off. This path replaces the EC2 deployment workflow.

## Setup status on 30 December 2026

**Trust is configured. Application delivery is off.** The setup used an MFA-backed temporary operator session. CloudFormation created the GitHub OIDC provider and one release role per environment. We compared the deployed trust conditions and permissions with the [IAM template](../infra/delivery/oidc.mjs). Neither role had extra managed policies. This setup created no application resources and stored no AWS access keys in GitHub.

Both GitHub environments accept only the `main` branch. Production requires the repository owner's review. Both repository switches were unset at verification. The [PR build](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52745836184) passed at `d4f434c`. GitHub skipped the identity and release jobs as expected for a pull request.

### Next checks after merge

1. Leave both switches unset. Under **Actions → Verify studio → Run workflow**, select `main` and run the identity check for staging, then production. Approve the production check in GitHub. Confirm each run reports the expected temporary role and skips promotion. Record both run links privately.
2. Check that a different branch, fork or environment cannot assume the production role. Investigate any mismatch without logging tokens or broadening trust.
3. Obtain separate approval for a [private target](#bootstrap-a-private-target-separately). The [earlier synthetic test](TEMPORARY-STAGING.md#singapore-smoke-test) used the operator's session and its resources were deleted. It did not exercise GitHub OIDC or live rollback.
4. Enable staging alone for a controlled release. Confirm the served build and rehearse rollback before considering production. Keep public access closed pending the [release decision](RELEASE-CHECKLIST.md).

## What ships

1. The read-only build runs PostgreSQL tests, browser tests, release scanning, dependency audit and Lambda packaging. It outputs the commit, run ID, both package digests and the normalized SQL digest. Both artifacts expire after seven days.
2. A push to protected main with repository variable `STUDIO_DELIVERY=enabled` promotes that run to staging. A successful staging job and `STUDIO_PRODUCTION=enabled` request production approval. Only the repository owner can approve this personal repository's production release. Approve in GitHub after reviewing the staging evidence and [release checklist](RELEASE-CHECKLIST.md). A newer main commit invalidates a pending release at job start.
3. Each environment serializes promotions. The job verifies both packages against the build output, obtains a 30-minute AWS session over OIDC and verifies the account and role. It uses the same GitHub artifacts in each environment. No application dependencies are installed with release permissions.
4. [Promotion](../infra/delivery/release.py) checks the target stack, schema marker, private gate, versioned buckets, API, anonymous session, denied preview and current site. It stores the packages and recovery manifest in versioned S3 under `builds/<commit>/<run>/<attempt>/`. It publishes code to all three functions, updates their live aliases using revision checks, tests the API, uploads assets with checksums and writes the HTML entry point last. It verifies the live aliases and the served HTML digest. These checks do not exercise actual login, inference or email.
5. On a handled cutover failure the job restores prior aliases and previous versions of overwritten files, probes again and fails the run. A first release creates a private maintenance page for recovery. New unreferenced files can remain. There is no automatic database reversal. A forced runner termination, lost credentials or service outage can interrupt recovery. Stop releases, inspect the saved manifest, restore the recorded aliases and S3 object versions with the operator role, then verify the endpoint before resuming. Never automatically reverse acknowledged edits.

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
- Validate with private synthetic accounts, test rollback and recovery, and complete [hosted readiness](AWS-ROLLOUT.md) before considering public access. Set only the staging switch for the initial rehearsal. To pause, remove the switches and review any already-running jobs. To revoke access, remove the release roles and review other consumers before removing a shared OIDC provider.

## Offline verification

~~~sh
node infra/staging/check.mjs
node infra/delivery/check.mjs
python -B -m unittest discover -s infra/delivery
actionlint
~~~

The tests exercise role isolation, migration mismatch, artifact integrity, release ordering, failed alias changes, failed uploads, first deployment and recovery. They use fixtures. A successful local suite or PR check cannot establish that AWS accepted a GitHub token or that live rollback works.
