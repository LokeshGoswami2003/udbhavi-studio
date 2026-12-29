# Udbhavi Studio launch plan

30 December 2026 · Public beta without invitations · Planning only

**Decision.** Use AWS Lambda for application compute and Neon Free PostgreSQL for hosted data. This replaces the EC2 and private Multi-AZ RDS proposal. Keep temporary staging and GitHub Actions. The goal is low idle cost. Neon Free has hard limits and no contracted uptime guarantee. A single-digit monthly infrastructure bill is a target for a lightly used beta, excluding AI and other [variable costs](AWS-ROLLOUT.md#public-beta-cost-estimate).

**Next change.** Separate database access from HTTP handlers and test it against real PostgreSQL locally and in CI. Keep the current SQLite data intact. No hosted resources, release, paid upgrade or transfer of user data is authorized by this document.

## What we should ship

Let applicants try the sample, import, edit and download without signing in. Explain server processing before a real import or preview. Offer one sign-in panel to keep work across devices or use AI. Return to the same step, ask before moving guest work, and keep editing and export available when AI is off. Allow deleting the last résumé, exporting history and closing the account.

| Area | Working design and detailed guide |
| --- | --- |
| Persistence | [Neon and the migration plan](POSTGRES.md) covers ownership, sessions, project revisions, immutable versions, usage and recovery. |
| Identity | [In-app sign-in](AUTHENTICATION.md) proposes self-hosted Better Auth, Google, GitHub, LinkedIn and email codes via SES. Providers handle their consent screens. |
| Delivery | [Serverless architecture](AWS-ROLLOUT.md) covers CloudFront, private S3, API Gateway, Lambda, GitHub OIDC and rollback. |
| Privacy | [Privacy review](PRIVACY.md) covers geography, AI choice, retention, deletion, rights and incidents. |
| Operations | [Access](ACCESS.md) and the [release checklist](RELEASE-CHECKLIST.md) distinguish local tooling, proposed controls and release evidence. |

## What the scan established

At `526f197`, the [Linux main run](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52593466218/job/162740662543) passed 41 unit and 21 browser tests through archive verification and upload. This checkpoint includes the guest-session isolation and custom-section preview fixes. It covers the current application. PostgreSQL, social login, live model routing and the Lambda path still need their own evidence.

| Area | Verified baseline | What could stop launch |
| --- | --- | --- |
| Editor | [React client](../client/main.tsx), [Express API](../server/app.ts), PDF worker, local file parsing, versions, undo, job copies, chat, JSON archive and password-confirmed account deletion exist. | Social login must preserve work held only in the tab. Current deletion requires a local password. The UI assumes at least one project. |
| Identity | [Store](../server/store.ts) uses scrypt, random sessions stored as digests, a seven-day lifetime and explicit guest transfer. HTTPS cookie protections depend on `PUBLIC_ORIGIN`. | No implemented social login, email confirmation or recovery. A missing email currently means guest. After session expiry the cleanup can delete that owner and its projects. Change this before enabling social login. |
| Persistence | Six SQLite tables with WAL, snapshots and [a verified backup utility](../server/backup.ts). The API also queries SQLite directly. | The local process owns the database. Moving a connection string alone cannot port the synchronous queries, counters or whole-document concurrency check. No off-host restore witnessed. |
| AI | [Server adapter](../server/assistant.ts) supports streaming and non-streaming. Default daily limits are 10 personal turns and 50 shared attempts. Additional attempts can be billable. | [Sample IAM policy](../infra/bedrock-runtime-policy.example.json) only grants non-streaming invocation. Visual review defaults on when available. No monetary stop, actual token ledger or verified retention configuration. |
| Delivery | [CI](../.github/workflows/ci.yml) verifies PRs and main. The [manual workflow](../.github/workflows/deploy.yml) targets a single EC2 host. | Keep the old workflow out of beta deployment. The proposed solo-developer PR rule requires the `verify` check with zero required reviewers. It was prepared offline. Confirm enforcement separately. |

## Implementation order

Each step should leave a working build. Provider registration planning, privacy review and a local Lambda packaging experiment can start alongside database work. Keep all fixtures synthetic.

| Order | Work | Evidence to proceed |
| --- | --- | --- |
| 1 · PostgreSQL | Move direct SQL behind an async interface, add versioned migrations, explicit guest and member kinds, shared usage controls and a PostgreSQL CI service. | Fresh setup and upgrade pass. Concurrent edits, duplicate retries, snapshots, quota and transfer tests preserve ownership and history. No implicit import of local data. |
| 2 · Authentication | Add the in-app panel, provider callbacks, email codes, empty dashboard, guest handoff and verified recovery. | A guest edit survives success, denial and retry. Transfer happens once. Test revocation, deletion and cross-account denial. Use mocked providers until staging. |
| 3 · Lambda compatibility | Adapt the existing Node API, stream chat, isolate PDF rendering, schedule cleanup and remove reliance on process memory. | Packaged functions work across cold and warm starts. Check retries, cancellation and isolation with two concurrent workers. |
| 4 · Delivery | Replace the host deployment path. Prepare reviewed infrastructure, scoped credentials, alerts, backups and temporary staging. | After approval, deploy one candidate, test real HTTPS callbacks and streaming, rehearse restore and rollback, then verify teardown. |
| 5 · Public beta | Complete the [release checks](RELEASE-CHECKLIST.md), including privacy, accessibility, security, cost and recovery. Promote the same verified build after an explicit launch decision. | Check guest access and all advertised providers. Observe five consenting sessions. Aim for four reviewed PDFs within ten minutes, zero lost work and zero unauthorized access. Track cost per completed PDF. |

## Decisions before provisioning or public access

- **Local database.** PostgreSQL for development and CI is recommended. Decide whether to retire local SQLite or keep an optional adapter before removing any support. Hosted mode must never fall back to SQLite.
- **Location.** Proposed app and Neon region is Singapore with Bedrock called through Mumbai. Confirm locations, processor terms, transfers and measured latency before real data. Revisit the provider if India-only storage is required.
- **Deployment.** Confirm AWS SAM or an alternative, domain, callback origins, SES region and support inbox. Approve the infrastructure change set and costs before provisioning.
- **Availability.** Agree on tolerable downtime and data loss, backup location, upgrade triggers and separate AI spend limits. If the free tier cannot meet them, revisit the plan before launch.
- **Scope.** Confirm operator, incident contacts, eligibility, pricing and whether any legacy data is authorized for migration. Default to an empty hosted database. Keep payments, enterprise SSO, ChatGPT plan use, persistent original uploads and employer-side ranking outside the beta.

Keep live identifiers, credentials, approvals and incident evidence in restricted operations storage outside Git.
