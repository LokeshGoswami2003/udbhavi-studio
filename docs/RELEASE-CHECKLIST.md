# Release decision record

[Launch plan](ROLLOUT.md) · Use the [operations handbook](OPERATIONS.md) to check the environment. Copy this template into restricted records for each candidate, infrastructure change, migration, incident or rollback. Keep this repository copy blank.

**Target — public beta on Lambda and Neon with persistent staging.** The [first private promotion](DELIVERY.md#first-production-promotion) is a baseline. Repeat applicable checks for the candidate under review. Keep public traffic closed until the applicable checks pass. Unchecked items are pending. Record each result with owner, timestamp and sanitized evidence. Any exception needs a named decision maker, expiry and mitigation. Never paste credentials, real résumés, raw logs, callback URLs with codes or database dumps here.

| Release field | Value to record privately |
| --- | --- |
| Candidate | Commit, Actions run, release digest, object version, expected schema and previous compatible release |
| Scope | UTC window, objective, environment, region, origin, gate deadlines, approved territories and ages, signup and abuse controls, enabled providers and model flags |
| Infrastructure | Reviewed change set, template hashes, safe parameter references, secret version references, role checks and before/after inventory |
| Delivery | Workflow attempt, approval record, Lambda and site checksums, manifest location, live aliases before and after, served HTML and synthetic results |
| Data | Database engine, migration checksums, grants, recovery point, deletion reconciliation and session revocation |
| Responsibility | Release owner, optional reviewer, privacy contact, incident primary and backup |
| Spend and recovery | Forecast service cost, spend alerts and AI allowance, restore point, tested recovery time and acceptable data loss |
| Decision | Go, hold or roll back, timestamp, outcome, remaining resources and charges, evidence location, follow-up owner and review date |

## 1. Before deploying the candidate

- [ ] Confirm two clean Linux main runs through archive verification. The [recorded green run](ROLLOUT.md#what-the-scan-established) supplies one checkpoint. Test shared public IPs, spoofed headers, throttling and sign-in retry behind CloudFront and API Gateway.
- [ ] PR tests use synthetic data only. Verify the PR rule on main requires an up-to-date passing `verify` job with zero mandatory reviewers. Check environment restrictions and the separate production approval. Unauthorized ref, fork, role and artifact substitution are rejected.
- [ ] [PostgreSQL contract](POSTGRES.md) passed for a clean schema and an upgrade. Two simultaneous updates, duplicate retries, competing transfers and a failed snapshot leave consistent owner, revision, history and usage records.
- [ ] Confirm app, Neon, SES and Bedrock regions, cost approval, infrastructure change set, access policies, secrets, backup destination and recovery objectives. Review [Neon thresholds](POSTGRES.md#free-tier-limits) and identify who can approve an upgrade. Production secrets and data are unavailable to staging. Health probes disclose no configuration.
- [ ] Provider registration tracker records owner, status, domain, exact redirect path and outstanding approval for Google, GitHub, LinkedIn and SES. Never store a secret in the tracker.

## 2. Private staging and availability

- [ ] Check the staging access deadline and infrastructure changes. Verify the candidate deployed through [Release Studio](DELIVERY.md#release-from-github). Prove that no production resources or credentials are accessible. Record the release digest and template version.
- [ ] Exercise cold and warm starts, Neon wake-up and concurrent traffic. Record median and p95 chat, save and PDF timings from India, function memory, DB connections, throttles and cost. Check native dependencies, fonts, layout headers, large exports and binary PDFs.
- [ ] Start sign-in on one instance and complete it on another. Verify cookies and redirects through CloudFront, direct API access controls, no cached personal responses and no secrets in logs. Verify chat arrives incrementally and a disconnect cannot cause duplicate edits.
- [ ] Simulate database interruption, quota exhaustion, overlapping cleanup jobs and stale connections. Verify recoverable drafts, snapshot consistency and usage records. Routine probes must allow Neon to sleep.
- [ ] Rehearse a bad release. Roll back Lambda aliases, gateway changes, schedule target and web assets against the compatible schema. Verify sessions, PDF output and cross-account denial.
- [ ] Verify each private gate rejects unauthorized traffic. Review expiry, retention and costs. Keep persistent staging and production in place. For any [disposable rehearsal](TEMPORARY-STAGING.md), verify teardown and expiry after cancellation and check for leftover resources or credentials. Retain sanitized evidence outside staging.

## 3. Before the first real résumé

- [ ] A new visitor can try the sample, import, edit and export without an invitation. Landing page traffic alone creates no stored workspace. Verify the eligibility notice, shared throttles, safe retry and accessible legal and support pages. Simulate abuse without blocking unrelated signed-in users.
- [ ] Run [authentication tests](AUTHENTICATION.md#server-controls-and-checks) for every enabled method on HTTPS, desktop and mobile. Verify refusal, recovery, wrong state, expiry, OTP replay, private email, cancelled login, second tab and session revocation. Test automatic linking and Account connections in both directions with email codes. Require verification on both sides. Confirm that different addresses stay separate and existing provider identities never switch workspaces.
- [ ] Signed-out visitors cannot import or preview a file or open the sample. Account B cannot read or change account A’s data. Verify sign-in, sign-out everywhere, expiry and deletion.
- [ ] Reopen on another device, create a job copy, edit, undo, export PDF and DOCX and inspect text, order, page breaks and links. Download the account archive, remove the last project and delete the account. Confirm access ends everywhere.
- [ ] Complete [privacy proof](PRIVACY.md#proof-before-public-beta). Legal scope, processor register, retention exceptions, notices, support and grievance contacts, choice records and deletion jobs are approved. No content in telemetry.
- [ ] Recreate the function deployment without copying application data. Rotate a runtime credential, test failure of an expired secret and a wrong database CA. Verify no fallback SQLite file.
- [ ] Complete the [isolated restore drill](POSTGRES.md#backup-and-recovery-drill) from an independent backup and a recent recovery point. Revoke restored sessions and replay withdrawals and erasures. Record measured data loss and elapsed recovery time. Keep restored production data out of staging.
- [ ] Demonstrate a failed migration blocks activation, a failed health probe rolls back safely and an in-flight edit survives or offers recovery. Confirm alarms reach the operator. Rehearse breach triage against each applicable clock.

## 4. Open public beta

- [ ] With AI off, manual edit, preview, restore and download work. With consent declined there are zero model calls. Images remain disabled. Verify effective Bedrock routing, project, retention, invocation logging and permission scope.
- [ ] With fictional consented data, exercise both streaming and non-streaming paths. Stop during a response. Retry and verify a completed turn is not billed twice. Check personal, shared, cost and retry controls. Demonstrate the kill switch and manual fallback.
- [ ] Verify Google, GitHub, LinkedIn and email codes on the public origin before announcing availability. Test the signup pause and ensure existing users retain safe access to their accounts. Confirm the monitored support channel.
- [ ] Verify the production digest matches staging, the public origin passes TLS and synthetic checks, backups are current and incident alerts reach the operator. Record the go/no-go decision before opening public traffic.
- [ ] After release, review five consenting sessions, time to reviewed PDF, unwanted changes, unresolved support issues, crashes and cost per export. Recheck Neon quotas and confirm no disposable test resources remain.

**Stop immediately** on cross-account access, unexplained data loss, unapproved sharing, missing deletion reconciliation, broken recovery or uncontrolled spend. Restrict admissions, disable the affected path, preserve minimal evidence and follow [operational rollback](AWS-ROLLOUT.md#deployment-and-rollback) and [incident handling](PRIVACY.md#user-rights-and-incident-handling).
