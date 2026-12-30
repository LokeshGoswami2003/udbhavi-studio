# Udbhavi Studio launch plan

30 December 2026 · Staging and production verified privately · Public beta pending

**Current checkpoint.** [Release Studio](DELIVERY.md#first-production-promotion) deployed `96591df` automatically to staging and promoted the same build to production after owner approval. Both environments passed the synthetic HTTP and cleanup checks. Both require a private header and keep public sign-in, mail and Bedrock disabled.

**Operations.** Keep two persistent environments with separate Neon Free projects. Review the [private access deadline](DELIVERY.md#first-production-promotion) before 29 January 2027. The budget target for light private testing is under US$5 per month across both environments. Actual charges depend on usage and retained resources. There is no hard spending cap. See [public beta cost assumptions](AWS-ROLLOUT.md#public-beta-cost-estimate).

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

At `441819d`, the [Linux main run](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52712430608) passed through archive verification and upload. The local PostgreSQL and authentication run passed 250 backend tests and 71 browser tests. See the [development database checks](POSTGRES.md) and [local provider checks](AUTHENTICATION.md). The [disposable staging run](TEMPORARY-STAGING.md#singapore-smoke-test) then verified the packaged Lambda handlers and teardown. The first continuous delivery run passed 58 Node tests and 22 browser scenarios in CI.

| Area | Verified baseline | What could stop launch |
| --- | --- | --- |
| Editor | The React client gates all workspaces behind sign-in. | Verify session expiry and recovery during editing. |
| Identity | Google, GitHub and LinkedIn sign-ins reached one local workspace with matching verified email addresses. | Test real provider callbacks, email delivery, recovery and security controls in staging. |
| Persistence | Both databases passed four migration checksum checks. Synthetic saves, conflict handling, isolation and explicit cleanup passed. | Rehearse independent backup and restore. Verify scheduled cleanup under load. |
| AI | [Server adapter](../server/assistant.ts) supports streaming and non-streaming. Default daily limits are 10 personal turns and 50 shared attempts. PostgreSQL records provider-reported token counts and reserves a fixed amount per attempt. | [Sample IAM policy](../infra/bedrock-runtime-policy.example.json) only grants non-streaming invocation. Verify usage against provider billing and review retention before launch. Visual review requires opt-in on PostgreSQL. |
| Delivery | [CI](../.github/workflows/ci.yml) verifies PRs. [Release Studio](DELIVERY.md#release-from-github) runs CI on main, deploys to staging automatically and waits for owner approval for production. Staging rollback and recovery passed. The same candidate reached both targets in the first continuous delivery run. | Review gate expiry and keep access restricted until launch review. |

## Implementation order

Keep fixtures synthetic until the [release checks](RELEASE-CHECKLIST.md) for real data pass. The next milestone is hosted sign-in on staging.

| Order | Work | Evidence to proceed |
| --- | --- | --- |
| 1 · Hosted identity | Configure a stable HTTPS callback origin, provider clients and verified email delivery in restricted staging. | Verify sign-in, linking, expiry, revocation, recovery and deletion across workers. |
| 2 · Chat and load | Verify streaming through CloudFront and API Gateway with an approved AI budget. Exercise concurrent PDF requests, database wake-up and quota exhaustion. | Measure first response and save times. Confirm cancellation and retry preserve edits and usage. Keep manual editing and export available with AI off. |
| 3 · Recovery and operations | Rehearse independent database restore, credential rotation and incident response. Check alarms, retention, privacy, security and accessibility. | Record recovery time and data loss. Verify erasure reconciliation and alert delivery. |
| 4 · Public beta | Review release evidence and make a separate decision to open access. | Check signed-out denial and all advertised providers. Observe five consenting sessions. Aim for four reviewed PDFs within ten minutes, zero lost work and zero unauthorized access. Track cost per completed PDF. |

## Decisions before public access

- **Local database.** Development and CI use PostgreSQL. Keep legacy SQLite data isolated.
- **Location.** The Lambda functions and Neon projects use `ap-southeast-1`. The planned Bedrock profile uses Mumbai. Confirm locations, processor terms, transfers and measured latency before real data. Revisit the provider if India-only storage is required.
- **Deployment.** CloudFormation manages the private targets. Confirm the public domain, callback origins, SES region and support inbox. Review infrastructure changes and costs separately from code promotion.
- **Availability.** Agree on tolerable downtime and data loss, backup location, upgrade triggers and separate AI spend limits. If the free tier cannot meet them, revisit the plan before launch.
- **Scope.** Confirm operator, incident contacts, eligibility, pricing and whether any legacy data is authorized for migration. Default to an empty hosted database. Keep payments, enterprise SSO, ChatGPT plan use, persistent original uploads and employer-side ranking outside the beta.

Keep live identifiers, credentials, approvals and incident evidence in restricted operations storage outside Git.
