# Udbhavi Studio launch plan

29 December 2026 · Proposed decisions · No resources provisioned by this plan

**Decision today — keep building locally, hold the public release.** The editor is ready for a deployment rehearsal with fictional data once CI is green. Start with an invite-only, free, adult pilot in India. Accept real résumés only after identity, privacy, restore and spend controls pass. This audience, budget and launch order are proposals. Revisit them before collecting data or buying infrastructure.

## What we should ship

An applicant can try the sample, import, edit and download without signing in. Explain server processing before a real import or preview. Offer one small sign-in panel when they want to keep their work across devices or use AI. Return to the exact step, ask before moving guest work, and keep editing and export available when AI is off. A user should be able to remove their last résumé, export their history or close their account without support.

| Decision | Recommended first release | Where to implement and verify |
| --- | --- | --- |
| Sign-in | Better Auth in the existing Express app, Google, GitHub, LinkedIn and email codes via Amazon SES. The panel belongs to Studio. Providers handle their own consent. | [Authentication and guest handoff](AUTHENTICATION.md) |
| Storage | Managed Amazon RDS for PostgreSQL in Mumbai. No live database, uploaded files or generated PDFs on the application disk. | [PostgreSQL, cutover and recovery](POSTGRES.md) |
| Privacy | Explicit AI choices, verified rights requests, content-free logs, tested deletion, documented retention exceptions. | [Privacy and compliance work plan](PRIVACY.md) |
| Delivery | Keep Node 24, EC2, Caddy and systemd for the pilot. Use one tested release through staging and production. Manage infrastructure as code. | [AWS, GitHub Actions and credentials](AWS-ROLLOUT.md) |
| Operations | Separate environments and roles. Start with AI off. Require an actual restore, rollback, secret rotation and incident exercise before pilot traffic. | [Release checklist](RELEASE-CHECKLIST.md) |

### What the scan established

The initial assessment compared local `8425144` with GitHub `9e94df4`. The [cleanup](RELEASE-NOTES.md) shipped to the repository in `02f35e7` after that assessment. The original scan covered tracked files, GitHub's push run and a fresh local clone. Cloud inventory, GitHub environment settings, provider approvals, domain control, private customer records and live model access were outside the check. Do not infer a deployment from a workflow file.

| Area | Verified baseline | What could stop launch |
| --- | --- | --- |
| Editor | [React client](../client/main.tsx), [Express API](../server/app.ts), PDF worker, local file parsing, versions, undo, job copies, chat, JSON archive and password-confirmed account deletion exist. | Social login must preserve work held only in the tab. Current deletion requires a local password. The UI assumes at least one project. |
| Identity | [Store](../server/store.ts) uses scrypt, random sessions stored as digests, a seven-day lifetime and explicit guest transfer. HTTPS cookie protections depend on `PUBLIC_ORIGIN`. | No implemented social login, email confirmation or recovery. A missing email currently means guest. After session expiry the cleanup can delete that owner and its projects. Change this before enabling social login. |
| Persistence | Six SQLite tables with WAL, snapshots and [a verified backup utility](../server/backup.ts). The API also queries SQLite directly. | The host holds the database. Moving a connection string alone cannot port the synchronous queries, counters or whole-document concurrency check. No off-host restore witnessed. |
| AI | [Server adapter](../server/assistant.ts) supports streaming and non-streaming. Default daily limits are 10 personal turns and 50 shared attempts. Additional attempts can be billable. | [Sample IAM policy](../infra/bedrock-runtime-policy.example.json) only grants non-streaming invocation. Visual review defaults on when available. No monetary stop, actual token ledger or verified retention configuration. |
| CI | [Verify studio](../.github/workflows/ci.yml) already runs on PRs and main. [GitHub run 52470231367](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52470231367/job/162319858755) failed after 18 browser passes. | The last test timed out waiting for **Explore sample** at [the stale-save test](https://github.com/LokeshGoswami2003/udbhavi-studio/blob/9e94df4/tests/workspace.spec.ts#L944), before its stale-save assertions. Shell check, runtime audit, packaging and upload were skipped in that run. |
| Release | [Manual deployment](../.github/workflows/deploy.yml) uses GitHub OIDC, S3 and SSM. [Activation](../infra/activate.sh) checks a digest and can revert a failed local check. | Each environment rebuilds. Generic shell access, writable releases, dependency install on host, incomplete readiness and external rollback need attention. Existing [runbook](DEPLOYMENT.md) describes a SQLite host. |

**Original baseline.** In a separate clone of `8425144` on Windows with Node 24.13.0 and Bedrock off, `npm ci`, `npm run check`, `npm test` (36/36), `npm run build`, `npm run test:e2e` (19/19 in Chrome), both release scans including a test archive, and the runtime audit (zero reported vulnerabilities) passed. Vite warned about a client chunk over 500 kB. The tracked suite includes four unit test files and one browser spec. Another 23 test/helper files are locally excluded. Review and sanitize useful cases individually before adding them to CI. Local results do not certify Linux, OAuth, PostgreSQL, accessibility or live AI.

**Earlier CI failure.** All 19 browser cases shared a server. Sign-out and account deletion also start fresh guest sessions. In a controlled local test, the first guest saw **Explore sample** with HTTP 200. After 19 more fresh sessions from the same address, guest 21 received HTTP 429, saw the throttle message and had no **Explore sample** button. This reproduces the visible symptom. The [guest limiter](../server/app.ts#L175) is a likely cause on a fast runner, though the failed GitHub run did not record the HTTP status.

**Follow-up.** Each [workspace browser test](../tests/workspace.spec.ts) now starts a fresh app and logs API routes and statuses on failure. The [guest limit test](../tests/app.test.ts) still exercises the production limit. See the [tracked checks](SHOWCASE.md#tracked-automated-checks-in-this-repository) for current coverage. Verify repeat Linux runs through packaging. Test legitimate shared networks too. An entire class or job fair could share one public IP. Keep abuse protection, avoid unnecessary guest creation on the landing page and offer a clear retry time when throttled.

## Implementation order

Use small mergeable changes. Start provider applications and legal scoping on day one. They can outlast the coding work. The phases below use evidence to decide when to proceed.

| Order | Deliverable | Completion condition |
| --- | --- | --- |
| 1 · Establish baseline | Confirm CI stability through packaging. Confirm operator, pilot scope, domain, support inbox, AWS region and ceiling. Open separate provider registrations. | Two clean Linux runs, sanitized evidence, approval tracker with owners. |
| 2 · Decouple storage | Introduce an async repository, explicit account kind, empty dashboard and a database migration runner. Add a real PostgreSQL CI service. | Both store contract suites pass. Concurrent saves, quotas, transfers and expiry preserve data. |
| 3 · Sign in | Build the in-app panel, server sessions, verified email and provider adapters. Keep a local-only path for existing offline users. | Each advertised provider passes success, denial, recovery, linking, mobile return and sign-out. No legacy account can be claimed by matching email. |
| 4 · Protect user data | Implement notices, consent records, privacy controls, deletion reconciliation, limits and monitoring. Review territory and retention rules. | Pass the [privacy acceptance tests](PRIVACY.md#proof-before-invites) and get a documented scope decision. |
| 5 · Rehearse on AWS | Provision isolated staging from code, migrate a fictional dataset, deploy via OIDC, replace the host and rehearse recovery. | One exact artifact passes HTTPS and isolation checks, backup restore, account erasure replay, secret rotation and rollback. |
| 6 · Run the pilot | Approve production separately. Admit five invited adults first. Start manual-only, then opt in to measured AI. | Review five observed sessions. Proposed target is four reviewed PDFs within ten minutes, zero data loss, cross-account reads or unapproved AI sends. Record failures and fix before expanding. |
| 7 · Decide public launch | Review support load, cost per completed PDF, abuse signals, accessibility, uptime and legal coverage. | Explicit go/no-go. Decide geography, pricing, license and higher availability separately. |

Steps 2–4 can overlap once the identity and storage contracts are agreed. Build staging infrastructure in parallel using fictional fixtures. The public repository must contain only safe templates, public documentation and synthetic examples. Keep real approvals, configuration identifiers, evidence and incident records in restricted storage.

## Decisions before spending or inviting

- Choose a real domain, support and security contacts, the legal operator and who covers incidents. The examples use reserved domains.
- Confirm whether any authorized existing accounts need migration. Default to an empty hosted database. Keep local data local unless a user deliberately imports it.
- Approve a monthly operating budget. The [Mumbai estimate](AWS-ROLLOUT.md#pilot-cost-envelope) separates infrastructure from AI. A single application host and Single-AZ database accept downtime during a failure.
- Decide whether a pending provider delays all invitations. Proposed default is to pilot with available methods clearly labelled and require all four for the planned public release.
- Keep payments, enterprise SSO, ChatGPT plan use, persistent originals and employer-side ranking outside this release. Reassess privacy, processor agreements, support and pricing if any enter scope.
