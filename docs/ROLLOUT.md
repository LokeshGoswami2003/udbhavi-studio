# Udbhavi Studio launch plan

30 December 2026 · Staging and production verified privately · Public beta pending

**Current checkpoint.** The [operations handbook](OPERATIONS.md) tracks the active deployments, owner controls and recovery procedures. Private staging supports social sign-in. Production remains on the first approved build. Both passed synthetic HTTP and cleanup checks. Staging email codes passed a one-inbox test. [Bedrock setup](DELIVERY.md#private-staging-bedrock) is a separate operator step.

**Product goal.** A signed-in applicant should be able to import a résumé, tailor a copy to a vacancy, review the changes, export the PDF and recover the original. The [product plan](PLAN.md) covers the experience. The [showcase](SHOWCASE.md) includes examples and the [release notes](RELEASE-NOTES.md) track milestones.

**Operations.** Keep two persistent environments with separate Neon Free projects. Review the [private access deadline](DELIVERY.md#first-production-promotion) before 29 January 2027. The infrastructure target for light private testing is under US$5 per month across both environments, excluding model usage. Actual charges depend on usage and retained resources. There is no hard spending cap. See [public beta cost assumptions](AWS-ROLLOUT.md#public-beta-cost-estimate).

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
| Identity | All three methods reached one local workspace. The operator confirmed private staging sign-in. [Staging evidence](AUTHENTICATION.md#staging-results) confirms two saved links. | Verify the LinkedIn link, inbox placement, recovery and security controls. |
| Persistence | Both databases passed four migration checksum checks. Synthetic saves, conflict handling, isolation and explicit cleanup passed. | Rehearse independent backup and restore. Verify scheduled cleanup under load. |
| AI | [Server adapter](../server/assistant.ts) supports streaming and non-streaming. Default daily limits are 10 personal turns and 50 shared attempts. PostgreSQL records provider-reported token counts and reserves a fixed amount per attempt. | [Sample IAM policy](../infra/bedrock-runtime-policy.example.json) covers both invocation modes. Verify usage against provider billing and review retention before launch. Visual review requires opt-in on PostgreSQL. |
| Delivery | [CI](../.github/workflows/ci.yml) verifies PRs. [Release Studio](DELIVERY.md#release-from-github) runs CI on main, deploys to staging automatically and waits for owner approval for production. Staging rollback and recovery passed. The same candidate reached both targets in the first continuous delivery run. | Review gate expiry and keep access restricted until launch review. |

## Implementation order

The next milestone is a complete private session from sign-in to an exported PDF. Use a consenting operator and fictional résumé content. The [release checklist](RELEASE-CHECKLIST.md) covers real applicant data and public access.

| Order | Work | Evidence to proceed |
| --- | --- | --- |
| 1 · Private user journey | Confirm LinkedIn reconnects to the same workspace. Use a fictional résumé on desktop and mobile. Import, edit a job-specific copy, undo, export and reopen it. | Check the original is intact, the PDF matches the preview and signing out everywhere revokes another session. Exercise deletion on a disposable account. |
| 2 · Account recovery | Extend the [one-inbox test](AUTHENTICATION.md#private-staging-email-codes) to recovery. Choose a branded domain and support mailbox for launch later. | Check delivery, expired and replayed codes, recovery, bounce handling and identity collisions. |
| 3 · Chat and load | Test the coach on a vague request, a correction and a multi-role edit. Check for plain language and invented facts. Verify streaming through CloudFront and API Gateway with an approved AI budget. Exercise concurrent PDF requests, database wake-up and quota exhaustion. | Measure first response and save times. Confirm cancellation and retry preserve edits and usage. Keep manual editing and export available with AI off. |
| 4 · Recovery and operations | Rehearse independent database restore, credential rotation and incident response. Check alarms, retention, privacy, security and accessibility. | Record recovery time and data loss. Verify erasure reconciliation and alert delivery. |
| 5 · Public beta | Review release evidence and make a separate decision to open access. | Check signed-out denial and all advertised providers. Observe five consenting sessions. Aim for four reviewed PDFs within ten minutes, zero lost work and zero unauthorized access. Track cost per completed PDF. |

## Decisions before public access

- **Local database.** Development and CI use PostgreSQL. Keep legacy SQLite data isolated.
- **Location.** The Lambda functions and Neon projects use `ap-southeast-1`. The planned Bedrock profile uses Mumbai. Confirm locations, processor terms, transfers and measured latency before real data. Revisit the provider if India-only storage is required.
- **Deployment.** CloudFormation manages the private targets. Confirm the public domain, callback origins, SES region and support inbox. Review infrastructure changes and costs separately from code promotion.
- **Availability.** Agree on tolerable downtime and data loss, backup location, upgrade triggers and separate AI spend limits. If the free tier cannot meet them, revisit the plan before launch.
- **Scope.** Confirm operator, incident contacts, eligibility, pricing and whether any legacy data is authorized for migration. Default to an empty hosted database. Keep payments, enterprise SSO, ChatGPT plan use, persistent original uploads and employer-side ranking outside the beta.

Keep live identifiers, credentials, approvals and incident evidence in restricted operations storage outside Git.
