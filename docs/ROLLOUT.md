# Udbhavi Studio launch plan

30 December 2026 · Public beta without invitations · Neon development database verified

**Decision.** Use AWS Lambda for application compute and Neon Free PostgreSQL for hosted data. This replaces the EC2 and private Multi-AZ RDS proposal. Keep temporary staging and GitHub Actions. The goal is low idle cost. Neon Free has hard limits and no contracted uptime guarantee. A single-digit monthly infrastructure bill is a target for a lightly used beta, excluding AI and other [variable costs](AWS-ROLLOUT.md#public-beta-cost-estimate).

**Current checkpoint.** The [first restricted staging run](TEMPORARY-STAGING.md#singapore-smoke-test) passed with synthetic accounts on AWS and Neon. Real Google, GitHub and LinkedIn sign-ins reached one workspace locally through matching verified email addresses. Hosted callbacks, real email delivery, live AI streaming, recovery, privacy review and load testing remain open.

## What we should ship

Require sign-in before opening the editor, sample, import, templates or export. Explain server processing before import. Keep editing and export available when AI is off.

| Area | Working design and detailed guide |
| --- | --- |
| Persistence | [Neon and the migration plan](POSTGRES.md) covers ownership, sessions, project revisions, immutable versions, usage and recovery. |
| Identity | [Member sign-in](AUTHENTICATION.md) uses self-hosted Better Auth, email codes and configured social providers. |
| Delivery | [Serverless architecture](AWS-ROLLOUT.md) covers CloudFront, private S3, API Gateway, Lambda, GitHub OIDC and rollback. |
| Privacy | [Privacy review](PRIVACY.md) covers geography, AI choice, retention, deletion, rights and incidents. |
| Operations | [Access](ACCESS.md) and the [release checklist](RELEASE-CHECKLIST.md) distinguish local tooling, proposed controls and release evidence. |

## What the scan established

At `441819d`, the [Linux main run](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52712430608) passed through archive verification and upload. The local PostgreSQL and authentication run passed 250 backend tests and 71 browser tests. See the [development database checks](POSTGRES.md) and [local provider checks](AUTHENTICATION.md). The [Lambda handlers and packaging checks](AWS-ROLLOUT.md#local-lambda-verification) are a separate change. Repeat the integration checks on the release candidate behind HTTPS.

| Area | Verified baseline | What could stop launch |
| --- | --- | --- |
| Editor | The React client gates all workspaces behind sign-in. | Verify session expiry and recovery during editing. |
| Identity | Better Auth replaces the password bridge. | Test real provider callbacks, email delivery, recovery and security controls in staging. |
| Persistence | PostgreSQL holds member data, usage, history and shared limits. | Rehearse backup, restore and scheduled cleanup. |
| AI | [Server adapter](../server/assistant.ts) supports streaming and non-streaming. Default daily limits are 10 personal turns and 50 shared attempts. PostgreSQL records provider-reported token counts and reserves a fixed amount per attempt. | [Sample IAM policy](../infra/bedrock-runtime-policy.example.json) only grants non-streaming invocation. Verify usage against provider billing and review retention before launch. Visual review requires opt-in on PostgreSQL. |
| Delivery | [CI](../.github/workflows/ci.yml) verifies PRs and main. AWS trust and both main-only GitHub environments are configured. Production requires owner approval. Both release switches are off. | Run [both identity checks](DELIVERY.md#next-checks-after-merge) after merge, rehearse rollback on an approved private target and keep public traffic disabled until launch review. |

## Implementation order

Each step should leave a working build. Provider registration planning, privacy review and a local Lambda packaging experiment can start alongside database work. Keep all fixtures synthetic.

| Order | Work | Evidence to proceed |
| --- | --- | --- |
| 1 · PostgreSQL | Apply all numbered migrations and grants. | Verify restricted roles, isolation and concurrency. |
| 2 · Authentication | Verify member-only access. | Validate email, social return, expiry, revocation, deletion and denied access across workers. |
| 3 · Lambda compatibility | Adapt the existing Node API, stream chat, isolate PDF rendering, schedule cleanup and remove reliance on process memory. | Packaged functions work across cold and warm starts. Check retries, cancellation and isolation with two concurrent workers. |
| 4 · Delivery | Replace the host deployment path. Prepare reviewed infrastructure, scoped credentials, alerts, backups and temporary staging. | After approval, deploy one candidate, test real HTTPS callbacks and streaming, rehearse restore and rollback, then verify teardown. |
| 5 · Public beta | Complete the [release checks](RELEASE-CHECKLIST.md), including privacy, accessibility, security, cost and recovery. Promote the same verified build after an explicit launch decision. | Check signed-out denial and all advertised providers. Observe five consenting sessions. Aim for four reviewed PDFs within ten minutes, zero lost work and zero unauthorized access. Track cost per completed PDF. |

## Decisions before provisioning or public access

- **Local database.** Development and CI use PostgreSQL. Keep legacy SQLite data isolated.
- **Location.** Proposed app and Neon region is Singapore with Bedrock called through Mumbai. Confirm locations, processor terms, transfers and measured latency before real data. Revisit the provider if India-only storage is required.
- **Deployment.** Confirm AWS SAM or an alternative, domain, callback origins, SES region and support inbox. Approve the infrastructure change set and costs before provisioning.
- **Availability.** Agree on tolerable downtime and data loss, backup location, upgrade triggers and separate AI spend limits. If the free tier cannot meet them, revisit the plan before launch.
- **Scope.** Confirm operator, incident contacts, eligibility, pricing and whether any legacy data is authorized for migration. Default to an empty hosted database. Keep payments, enterprise SSO, ChatGPT plan use, persistent original uploads and employer-side ranking outside the beta.

Keep live identifiers, credentials, approvals and incident evidence in restricted operations storage outside Git.
