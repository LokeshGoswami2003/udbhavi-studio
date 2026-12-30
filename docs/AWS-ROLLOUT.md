# Serverless architecture and delivery

[Launch plan](ROLLOUT.md) · 30 December 2026 · [Private staging and production verified](DELIVERY.md#first-production-promotion)

AWS Lambda and Neon Free PostgreSQL are selected for the public beta. The [delivery workflow](DELIVERY.md) promotes verified packages to preconfigured private targets. Database migration, infrastructure changes and public launch remain separate operator decisions. No always-on application host, load balancer, NAT gateway, private RDS instance or database proxy function is planned.

## Hosted architecture

Both private environments use the architecture below. Staging offers [social sign-in](AUTHENTICATION.md#staging-results) behind a temporary browser gate. Production blocks sign-in. Staging also supports one verified SES inbox and [optional text-only Bedrock](DELIVERY.md#private-staging-bedrock). Production keeps both off.

~~~text
Browser → HTTPS → CloudFront (one Studio origin)
                    ├─ Website assets → private S3 bucket
                    └─ /api/* → Regional API Gateway REST API
                                  ├─ App Lambda → Neon, identity providers, SES, Bedrock
                                  └─ Preview Lambda → session check, in-memory PDF → browser

EventBridge Scheduler → Cleanup Lambda → Neon
GitHub Actions → OIDC → versioned packages, website assets and Lambda aliases
MFA-backed operator → CloudFormation → trust and application infrastructure
~~~

Keep one codebase and share validation, authorization, rendering and storage logic. The [target template](../infra/delivery/target.mjs) routes traffic to the `live` alias of each function. Load-test the current settings before opening access.

| Function suffix | Memory | Responsibilities |
| --- | ---: | --- |
| `-api` | 1,024 MB | Adapt Express, preserve session cookies, handle account and project routes, stream chat and export. Keep model-side layout checks working even when preview has a separate handler. |
| `-preview` | 2,048 MB | Route `POST /api/preview` here before the general API route. Authenticate, enforce limits, render in memory and return PDF bytes with the existing layout header. Test binary handling, fonts and large headers. |
| `-cleanup` | 256 MB | Run bounded, idempotent expiry batches with a shared lock and retry alarm. Invoke the [one-shot PostgreSQL worker](../server/cleanup.ts). The scheduler invokes cleanup every six hours in each private environment. |

### Region and connectivity

The API, Lambda functions and separate Neon projects run in `ap-southeast-1`. Review [cross-border data processing](PRIVACY.md#hosted-data-locations) and test from India. Use the pooled Neon endpoint with verified TLS from Lambda outside a customer VPC. This uses a publicly reachable endpoint. Private connectivity would require a different design and cost review.

Keep the India Kimi profile. The [adapter](../server/assistant.ts#L472) uses `BEDROCK_REGION` independently of the Lambda runtime region. The API requires the explicit value `ap-south-1` and configured spend limits when Bedrock is enabled. Verify the SES sender and production access in its chosen region separately.

### Local Lambda verification

Use Node 24.11 or newer in the 24.x series. After `npm ci`, run `npm run check`, `npm run build` and `npm run check:lambda`. The [packager](../scripts/check-lambda.mjs) installs locked production dependencies in a temporary directory, removes browser-only packages and source maps, checks file types and size, then exercises the functions, fonts, PDF worker and native image renderer with a simulated Lambda stream. Linux x64 CI runs `npm run check:lambda -- --archive` with zip and unzip installed. It tests a fresh extraction before saving `output/lambda.zip`. Keep the browser build in `dist/` separate. Production must validate the candidate on the actual runtime.

Run `node --test tests/lambda.test.ts` with the [disposable PostgreSQL service](POSTGRES.md#test-without-cloud-access) for the HTTP and database integration tests. The [handler module](../server/lambda.mjs) exports three entry points for the same code package.

| Node.js 24 handler | Configuration |
| --- | --- |
| `server/lambda.api` | REST proxy for `/api/{proxy+}` and optional `GET /health`. Supply the API login and configured [sign-in methods](AUTHENTICATION.md). |
| `server/lambda.preview` | Only `POST /api/preview`. Supply the [preview login](POSTGRES.md#run-locally), omit provider credentials and deny mail and model permissions. |
| `server/lambda.cleanup` | Only the cleanup login. Schedule separately with retries and a failure alarm. A successful invocation returns whether it acquired the shared sweep lock. |

All three require a remote, TLS-verified `DATABASE_URL` and reject `DIRECT_DATABASE_URL`. Both HTTP functions require the same canonical HTTPS `PUBLIC_ORIGIN`, `BETTER_AUTH_SECRET` and a separate random `STUDIO_ORIGIN_SECRET` of at least 32 characters. Keep local mail off. Configure [streaming proxy integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-streaming-lambda-configure.html) for both, including binary previews. The [gateway adapter](../server/gateway.ts) accepts REST events, limits decoded bodies to 384 KiB and streams the reply through a private loopback socket. CloudFront must overwrite `X-Studio-Origin` with the shared origin secret and supply `CloudFront-Viewer-Address` including the port. Forward cookies, all query values, `Origin`, `Content-Type`, `Accept`, `Sec-Fetch-Site` and `User-Agent`. Apply edge throttling before Lambda. Never log the origin secret or viewer cookies.

Publish the entire website build including `reader/`. Serve the OCR worker with `Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'`. Keep this WebAssembly permission scoped to the worker. Verify scanned imports behind the CDN.

### Request and failure behavior

1. **First visit.** Restrict S3 reads to CloudFront through origin access control. Cache immutable assets. Serve the app shell only for website routes. Serve the sign-in screen without creating a workspace. Never rewrite API errors to the app shell.
2. **Personal requests.** Disable caching for all API paths, including callbacks, exports and previews. Forward required cookies, query parameters, request methods and headers including `Origin` and `Accept`. Preserve separate `Set-Cookie` headers, status codes and `Cache-Control: no-store`. Test spoofed forwarding headers, direct gateway access, HTTPS and CSRF. Replace the current loopback trust assumption.
3. **Sign-in.** Store OAuth state and member sessions in PostgreSQL. Verify callback and logout across workers. See [sign-in](AUTHENTICATION.md).
4. **Chat.** Use [API Gateway REST response streaming](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode.html) with a Lambda proxy integration set to `STREAM` and a [streaming handler](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html). Verify support in the chosen region. Test actual incremental delivery through CloudFront, gateway and adapter. Align origin idle, integration, function and model deadlines. Exercise long exports separately.
5. **Interrupted edits.** A disconnect can leave a function running. Stop sends a separate request keyed by project, chat and turn. PostgreSQL serializes it with claim and commit. The running worker checks the lease every two seconds during AI work. Verify cancellation before claim, during inference and after a successful save. Reconcile uncertain saves by turn ID. Preserve drafts and avoid automatic provider retries. Opening attribution, authenticated request limits and route quotas use shared data. The anonymous guard and layout cache are local optimizations.
6. **Capacity.** Set per-function concurrency limits against measured Neon connection, CPU and memory headroom. Throttle expensive routes and signup independently. A preview surge must leave room for sign-in and saving. Show a retry time during overload. Test a stalled database and multiple users sharing one IP.

### Private staging

Use the persistent [staging environment](DELIVERY.md#release-from-github) for release candidates. Staging and production each have their own database, roles, secrets and private access gate. Review expiry and ongoing storage costs before each rollout. Keep staging callbacks stable. Google has a separate staging project. GitHub and LinkedIn share nonproduction registrations with local development. Reserve independent production credentials. Never copy production data into staging.

Run cold and warm requests, sign-in on one instance and continuation on another, concurrent PDF and chat traffic, database wake-up, interruption and recovery. Record median and p95 first useful chat output, save time, preview latency, errors, memory, connections and cost per completed flow. Test local and shared networks. No production latency or scale guarantee follows from a local run.

The [disposable staging runbook](TEMPORARY-STAGING.md) applies only to a separately provisioned, short-lived rehearsal. For those resources, clean up on success, failure and cancellation. Use an independent expiry check restricted to the disposable stack. Verify temporary functions, schedules, aliases, DNS, objects, Neon resources and credentials are gone. Preserve protected release evidence and approved shared infrastructure. Never let cleanup target production.

## Credential boundaries

Before bootstrap, verify root and operator MFA, a tested recovery path and temporary access. Keep reviewed infrastructure changes separate from routine releases. Use a dedicated stack role with restricted pass-role permissions. Review replacements and protect production data resources against accidental deletion. Keep durable audit trails and alarms outside temporary stack lifecycles. Configure per-environment Bedrock and image flags off until verified, with no exempt production users.

| Principal | Minimum practical access | Explicit exclusion |
| --- | --- | --- |
| Local engineer | Temporary IAM Identity Center profile for sandbox resources. Fake providers and disposable DB by default. | Production exports, permanent AWS access keys and customer data in development. |
| PR and test jobs | Read repository content, install dependencies and run isolated services with throwaway credentials. | AWS credentials, OIDC write permission, real user data or production secrets. |
| GitHub delivery job | One OIDC role per environment. Upload versioned packages and website assets, publish Lambda code, switch live aliases, read stack outputs and retrieve the dedicated probe token. See [delivery setup](DELIVERY.md#setup-status-on-30-december-2026). | No direct read of the runtime secret, role passing, IAM changes, database migration or infrastructure provisioning. Treat code publishing as privileged because deployed code runs with application permissions. |
| API Lambda | Read only its runtime secrets, send from the approved SES identity, write sanitized logs and invoke the approved model when enabled. | Schema changes, deployment, migration secrets and administrative Neon access. |
| Preview and cleanup | Separate execution roles and limited database grants for session validation or expiry respectively. Scheduler can invoke only cleanup. | Model, email, owner-level DB access and unrelated secrets. |
| Migrator | Isolated one-shot job with reviewed migrations and a dedicated direct connection. | Runtime traffic, mail and model access. |
| Recovery operator | Audited temporary access to protected backups and deletion reconciliation. | Routine app and CI access. |

### Where values live

- GitHub environment variables hold nonsecret deployment identifiers. Frontend `VITE_*` variables are public. Keep all live values and evidence outside this repository.
- Use function configuration for validated origins, region settings, feature flags, limits and secret references. Reject missing HTTPS configuration, invalid limits or a local DB path in hosted mode.
- Use [Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/best-practices.html) per environment for pooled and direct Neon credentials, OAuth secrets, OTP protection and auth keys. Scope secret reads and key decryption per role. Use short-lived in-memory caching with refresh on rotation. Never print connection strings.

- Maintain a private register of owner, scope, last change, expiry, rotation and revocation procedure. Exercise [rotation](https://docs.aws.amazon.com/secretsmanager/latest/userguide/rotating-secrets.html) in staging. Reconnect pools with the new DB credential, verify both new and draining requests, then retire the old credential. Follow the provider's supported secret overlap or a maintenance window. For auth keys follow the [library's rotation strategy](https://better-auth.com/docs/reference/security) and test stored encrypted values and active sessions. In a leak, revoke or isolate first, rotate, invalidate affected sessions, investigate access and artifacts, and assess reporting obligations. Record the exercise without secret values.

## CI and delivery

The [delivery runbook](DELIVERY.md#what-ships) describes the promotion checks and recovery procedure. Review changes to the [CloudFormation templates](../infra/delivery/target.mjs) and their costs separately from application releases.

1. **Pull requests.** Protected main requires an up-to-date `verify` result. [CI](../.github/workflows/ci.yml) uses disposable PostgreSQL, provider mocks and offline infrastructure checks without cloud credentials.
2. **Main.** Each push runs CI once and produces the Linux Lambda ZIP and site archive. A manifest binds both package digests and the migration digest to the commit and workflow run.
3. **Staging.** [Release Studio](../.github/workflows/release.yml) deploys the verified packages automatically, checks the serving version and requests production review on success.
4. **Production.** After owner approval, the workflow promotes the same packages. Each environment serializes releases and checks that the commit still heads main. The private access gates remain in effect.

**OIDC trust.** Follow [GitHub's current AWS instructions](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws). Require `aud = sts.amazonaws.com` and the exact subject for this repository and specific environment. Verify the actual immutable owner/repository ID format before writing the policy. Do not assume a name-only subject. Use `id-token: write` only on the authorized job. For an environment subject, enforce `main` through [GitHub environment protection](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) as well. Test that a fork, a branch and a staging session cannot deploy production. Use an explicit manual production decision with an evidence checklist for the solo operator.

### Deployment and rollback

1. Verify the previous working versions, schema range, alarms and recovery point. Run additive migrations once under lock with the separate migrator. Abort on failure. Defer destructive changes until rollback compatibility expires.
2. Publish versioned functions and stage immutable frontend assets. Verify the API after switching aliases and publish the website entry point last. Keep the previous assets available to open tabs. Keep first-launch access restricted until checks pass.
3. Check HTTPS, cookies, handoff, ownership, preview, Undo, streaming, retries and cleanup. On regression restore compatible function aliases, schedule target, API configuration and previous website entry point. Verify cache refresh and active sessions.
4. Never undo acknowledged writes automatically. If no compatible build works, pause writes, preserve drafts and follow the [recovery drill](POSTGRES.md#backup-and-recovery-drill).

## AI and operational controls

The [example policy](../infra/bedrock-runtime-policy.example.json) covers both [`bedrock:InvokeModel`](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) and [`bedrock:InvokeModelWithResponseStream`](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ConverseStream.html) only for the intended target, applicable project including the default project, and required [India profile destinations](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-moonshot-ai-kimi-k3-1-highspeed.html). Retain profile conditions on destination models. Verify current ARNs, policy conditions, routing, effective retention and logging in staging. Test both invocation modes, denial of other profiles, cancellation and quota exhaustion. Use fictional inputs within an approved spend limit.

Add token, image and attempt accounting to [turnMetrics.ts](../server/turnMetrics.ts) and the provider adapter. Before each call reserve a conservative upper bound using validated input size, output limit, model tariff and remaining daily/monthly credits. Reject when uncertain. Count repairs and cancelled calls that reached AWS. Retain reservations until ambiguous usage is reconciled. No unlimited-user bypass in hosted mode. [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) supplies delayed alerts. Application enforcement is separate.

Monitor function errors, throttling, duration, initialization, concurrency, API latency, OTP abuse, PDF failures, overdue cleanup, backup freshness and Neon quotas. Record route names, request IDs, status, timing and cost units. Exclude bodies, query strings, credentials, email addresses and résumé content. Alert a named responder. Keep routine probes independent of the database so idle projects can sleep.

## Public beta cost estimate

Aim for single-digit USD per month for **light beta infrastructure** while Neon remains free. This is an unverified budget goal. Count [Lambda requests and GB-seconds](https://aws.amazon.com/lambda/pricing/) including time spent waiting on inference, [API Gateway calls and streaming](https://aws.amazon.com/api-gateway/pricing/), frontend delivery, logs, secret storage and reads, SES, backups and cross-region transfer. Reprice in the selected regions using measured requests, durations and bytes. Do not assume credits or free allowances.

Track model inference, domain, staging, optional WAF or provisioned concurrency, paid Neon capacity and tax separately. Set budget alerts at 50%, 80% and 100% of approved amounts. Agree on [Neon upgrade triggers](POSTGRES.md#free-tier-limits) and a separate enforceable AI ceiling before launch. Revisit the design if keeping compute warm, private networking or recovery guarantees become requirements.
