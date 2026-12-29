# Release decision record

[Launch plan](ROLLOUT.md) · Copy this template into restricted release records for each candidate. Keep this repository copy blank.

**Current decision — hold public traffic.** Unchecked items are pending. Record each result with owner, timestamp and sanitized evidence. Any exception needs a named decision maker, expiry and mitigation. Never paste credentials, real résumés, raw logs, callback URLs with codes or database dumps here.

| Release field | Value to record privately |
| --- | --- |
| Candidate | Commit, Actions run, release digest, object version, expected schema and previous compatible release |
| Scope | Environment, origin, approved territories and ages, invite cap, enabled providers and model flags |
| Responsibility | Release owner, reviewer, privacy contact, incident primary and backup |
| Spend and recovery | Approved service and AI budgets, restore point, tested recovery time and acceptable data loss |
| Decision | Go, hold or roll back, timestamp, evidence location and next review |

## 1. Before synthetic staging

- [ ] CI owner reproduced or diagnosed the [browser failure](ROLLOUT.md#what-the-scan-established). Two clean Linux main runs passed with archive verification. Test multiple legitimate users behind one public IP and a throttled guest retry. Verify that the proxy preserves the correct client address and production abuse controls remain active.
- [ ] PR tests use synthetic data only. Branch and environment protections are verified. Unauthorized ref, fork, role and artifact substitution are rejected.
- [ ] [PostgreSQL contract](POSTGRES.md) passed for a clean schema and an upgrade. Two simultaneous updates, duplicate retries, competing transfers and a failed snapshot leave consistent owner, revision, history and usage records.
- [ ] Infrastructure change set, cost estimate, access policy and recovery procedure reviewed. Production secrets and data are unavailable to staging. Health probes disclose no configuration.
- [ ] Provider registration tracker records owner, status, domain, exact redirect path and outstanding approval for Google, GitHub, LinkedIn and SES. Never store a secret in the tracker.

## 2. Before the first real résumé

- [ ] Verify invite restrictions on guest creation, import, preview, sign-in and model calls. Uninvited access cannot create data. Public legal and support pages remain available.
- [ ] Run [authentication tests](AUTHENTICATION.md#release-tests) for every enabled method on HTTPS, desktop and mobile. Verify refusal, recovery, wrong state, expiry, OTP replay, private email, cancelled login, second tab and session revocation. No linking by email alone.
- [ ] Guest A edits a sample, imports a fictional two-page file, selects a design and signs in. Guest work transfers once with confirmation. Account B cannot fetch, change, export, restore or remove A's data. A cancelled return, project cap or missing email preserves the draft.
- [ ] Reopen on another device, create a job copy, edit, undo, export PDF and DOCX and inspect text, order, page breaks and links. Download the account archive, remove the last project and delete the account. Confirm access ends everywhere.
- [ ] Complete [privacy proof](PRIVACY.md#proof-before-invites). Legal scope, processor register, retention exceptions, notices, support and grievance contacts, choice records and deletion jobs are approved. No content in telemetry.
- [ ] Rebuild the web host from code with no application data copied. Rotate a runtime credential, test failure of an expired secret and a wrong database CA. Verify no fallback SQLite file.
- [ ] Restore a private database copy. Revoke restored sessions and replay withdrawals and erasures. Record measured data loss and elapsed recovery time. Keep restored production data out of staging.
- [ ] Demonstrate a failed migration blocks activation, a failed health probe rolls back safely and an in-flight edit survives or offers recovery. Confirm alarms reach the operator. Rehearse breach triage against each applicable clock.

## 3. Before AI or expanded access

- [ ] With AI off, manual edit, preview, restore and download work. With consent declined there are zero model calls. Images remain disabled. Verify effective Bedrock routing, project, retention, invocation logging and permission scope.
- [ ] With fictional consented data, exercise both streaming and non-streaming paths. Stop during a response. Retry and verify a completed turn is not billed twice. Check personal, shared, cost and retry controls. Demonstrate the kill switch and manual fallback.
- [ ] Production uses the exact digest that passed staging. Review live TLS and basic synthetic checks before invitations. Start with five adults and a monitored support channel.
- [ ] Review pilot completions, time to reviewed PDF, unwanted changes, unresolved support issues, crashes and actual cost per export. Confirm all four requested sign-in methods are available before the planned public launch. Record a separate expansion decision.

**Stop immediately** on cross-account access, unexplained data loss, unapproved sharing, missing deletion reconciliation, broken recovery or uncontrolled spend. Restrict admissions, disable the affected path, preserve minimal evidence and follow [operational rollback](AWS-ROLLOUT.md#deployment-and-rollback) and [incident handling](PRIVACY.md#user-rights-and-incident-handling).
