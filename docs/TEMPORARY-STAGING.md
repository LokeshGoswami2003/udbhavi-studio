# Temporary synthetic staging

This runbook covers one operator-supervised check of a verified Linux candidate. It never promotes an application to production. Use [Release Studio](DELIVERY.md#release-from-github) for routine releases. The persistent staging and production targets have their own access deadlines and are outside this teardown procedure.

## What gets created

The [template generator](../infra/staging/template.mjs) emits native CloudFormation. It accepts the existing CI ZIP directly and uses REST proxy integrations with [response streaming](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-streaming-lambda-configure.html). It needs neither an additional packaging transform nor an always-on host.

- One Singapore stack contains a private S3 website, CloudFront with origin access control, a Regional REST API, API, preview and expiry Lambdas, four roles, short-lived log groups, error alarms and an expiring cleanup schedule. Alarms have no external notification target in this exercise.
- The [runner](../infra/staging/run.py) separately creates a fresh Neon Free PostgreSQL 17 project in Singapore, a versioned private code bucket and a single temporary Secrets Manager record. Only the migrator sees the direct database connection. Each function receives its own pooled login through a CloudFormation dynamic reference. The operator must protect access to function and origin configuration. Production needs a rotation plan.
- The public CloudFront hostname requires a random header checked by a viewer function on every route. Only the digest goes into the function. The gate expires after 75 minutes. No browser invitation or public account registration is enabled. The regional API requires its own key, and Lambda validates a separate origin header and the viewer address. Rate limits and API quotas are best effort. They cannot guarantee a dollar cap.
- The site has caching disabled during tests. The API and preview roles can write to their own log groups. The scheduler can invoke only cleanup. There is no Bedrock, SES or deployment permission on the application roles. An inert sender under the reserved .invalid domain satisfies the existing server configuration. The viewer gate denies sign-in and linking routes.
- The [fixture](../infra/staging/fixture.mjs) uses Better Auth on loopback with an in-memory inbox and the new staging database to acquire synthetic sessions. The [probe](../infra/staging/probe.py) sends these sessions through the real distribution. It checks anonymous access, origin denial, two owners, saved edits, conflicts, binary previews, layout headers, export, logout and one explicit cleanup invocation. This does not test real mail, provider approval or streamed inference.

## Review without provisioning

Use Node 24, Python 3.11 or newer and a dedicated Python environment. The tested local tools were boto3 1.45.10 and cfn-lint 1.64.0. Use the authenticated Neon CLI. The launcher expects a single Free organization. Keep private evidence, local AWS profiles and downloaded packages outside Git.

~~~sh
node infra/staging/check.mjs
node infra/staging/template.mjs /private/run/stack.json
cfn-lint -r ap-southeast-1 -t /private/run/stack.json
python -B infra/staging/test_runner.py
~~~

Take both artifacts from one successful, reviewed Linux run. Verify the downloaded artifact SHA-256 values against GitHub before unpacking. Put the inner lambda.zip and studio.tar.gz into a new private directory. Record their separate SHA-256 digests, the full commit, the workflow run and the review. Use a checkout with the same application and migrations. Review any differences in staging tooling. Never deploy from an untrusted branch or use the legacy EC2 workflow.

The plan command checks the inner digests, package contents, template validity and name availability. It reads AWS and Neon and writes the local template. Use a fresh directory for each run. The name is derived from the first seven characters of the candidate commit.

~~~sh
python -B infra/staging/run.py plan PRIVATE_DIR FULL_SHA --code-sha ZIP_SHA256 --site-sha TAR_SHA256
~~~

## Create, probe and delete

Obtain approval for the exact scope, test cost and teardown. Verify the intended account and an MFA-backed temporary operator session with adequate remaining lifetime for creation and cleanup. A plain [GetSessionToken session without MFA](https://docs.aws.amazon.com/STS/latest/APIReference/API_GetSessionToken.html) cannot perform IAM operations. An MFA-protected IAM user with a single registered authenticator can use the optional `--mfa-file` argument with a private, single-use code file supplied by a secure credential prompt. Never put a code on a command line or in this repository.

~~~sh
python -B infra/staging/run.py run PRIVATE_DIR FULL_SHA --code-sha ZIP_SHA256 --site-sha TAR_SHA256
~~~

The runner compares every change-set resource with the rendered template and permits additions only. It runs teardown on success and failure. Keep the operator machine online. The [watchdog](../infra/staging/watchdog.py) uses the same temporary session and checks the run ID before starting cleanup at expiry. It runs locally and cannot survive a powered-off machine. CloudFront independently rejects requests after expiry. That gate alone cannot remove billable resources.

If interrupted, inspect the private run.json and expiry.log. Confirm the recorded account, project ID, stack ID and run tags. With active temporary access, retry cleanup for that exact record.

~~~sh
python -B infra/staging/run.py clean PRIVATE_DIR FULL_SHA
~~~

Check for a completed deletion in CloudFormation, no remaining website or code bucket, no runtime secret or orphaned roles, no remaining staging project and an empty cleanup_failures array. If a stack fails deletion, inspect the failed resources and their actual service state before retrying. Never broaden the target to a name prefix. The runner permanently deletes only its temporary secret. Keep the sanitized run record outside Git.

## Singapore smoke test

On 30 December 2026 the [Linux build of `0ba68d8`](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52716311936) ran with staging infrastructure from `e544ee3`. All 22 HTTP checks returned the expected status. The runner also invoked the cleanup function and confirmed it acquired the sweep lock. The schedule was created successfully. Its recurring invocation was not observed during the short run.

- CloudFront rejected a missing access header. The regional gateway denied direct access. The private site returned its HTML shell.
- The local test fixture issued two synthetic Better Auth sessions that the hosted API accepted. A successful edit persisted on reread, a stale write returned 409, and a second user received 404 for the first user's project. This disposable test excluded hosted sign-in. See the later [persistent staging results](AUTHENTICATION.md#staging-results).
- The preview function returned PDF bytes and page metadata three times, including after the edit. The API returned a JSON account export. A foreign origin was denied, and both project and preview access returned 401 after logout.

The first authorized health request took 4.42 seconds. The three successful PDF requests took 1.63, 0.76 and 0.61 seconds. The successful save took 0.48 seconds. These are individual client round trips. Measure cold starts, sustained load and latency percentiles separately. Keep the detailed evidence in the private run directory.

CloudFormation reported all 36 resources deleted. A separate check confirmed removal of the distribution, gateway, functions, roles, log groups, both buckets, runtime secret and Neon project. The runner recorded no cleanup failures.

## Limits

Before a public beta, verify real OAuth and SES, the on-device OCR worker policy on the CDN, incremental chat and cancellation with a separately approved inference budget, throttling under concurrency, restore and rollback, automatic expiry during operator loss, billing and an independent hosted cleanup backstop. See the [release checklist](RELEASE-CHECKLIST.md). This procedure does not create production resources or authorize production traffic.
