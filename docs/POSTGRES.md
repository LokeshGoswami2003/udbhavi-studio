# Neon PostgreSQL and data migration

[Launch plan](ROLLOUT.md) · PostgreSQL 17 · Private staging and production

Studio requires PostgreSQL 17 for development and hosted environments. Starting on PostgreSQL creates no copy of an existing local workspace.

### Hosted verification, 30 December 2026

Staging and production each use a separate Neon Free project with distinct API, preview and cleanup logins. Both passed verification of all four migration checksums. The [first private production release](DELIVERY.md#first-production-promotion) verified synthetic saves, reloads, stale writes, owner isolation and cleanup in both environments. The delivery workflow checks a schema digest recorded by the operator. It cannot run migrations. The [backup and recovery drill](#backup-and-recovery-drill) remains open.

### Development verification, 30 December 2026

The local Express server used a dedicated Neon Free development project in Singapore with PostgreSQL 17.12. All three migrations ran twice on the direct endpoint. The pooled application login and the cleanup login passed separate permission checks. Only synthetic data was used.

Four one-page résumés were saved and exported. Checks covered guest signup, transfer consent, cross-owner denial, stale updates, archive contents, browser reload, streaming chat, duplicate delivery, Undo and Redo. The usage ledger recorded five provider attempts, including draft repairs. The repeated chat request added no attempt.

After an explicit development compute suspension, process health and the anonymous welcome request left the compute idle. The first authenticated project read took 1.665 seconds. Two subsequent reads took 390 and 397 ms. All three returned the same saved project. These are individual measurements from a local server. Repeat under staging traffic with Lambda and verify natural idle suspension, backups and account recovery before launch.

## Run locally

Install dependencies with `npm ci` on Node 24.11 or later. Use a dedicated empty PostgreSQL 17 database and three distinct roles. The migration role owns the database. Create two ordinary login roles named `studio_api` and `studio_cleanup` without memberships, ownership, elevated privileges or permission to bypass row security. Provision passwords outside the repository. The migration revokes public creation in the public schema, so use a database dedicated to Studio.

| Process | Connection supplied to that process | Command |
| --- | --- | --- |
| Schema owner | `DIRECT_DATABASE_URL` with the direct endpoint | `npm run db:migrate`, then `npm run db:grants -- studio_api studio_cleanup` |
| API | `DATABASE_URL` with the API login | `npm run dev` or `npm run build` followed by `npm start` |
| Expiry job | `DATABASE_URL` with the cleanup login | `npm run db:cleanup` once per scheduled invocation |

For the separate preview function, provision a fourth ordinary login and run `npm run db:grants -- studio_api studio_cleanup studio_preview`. Use a fresh role without inherited access. It can read Better Auth users and sessions, read the owner fields needed to check membership and update rate counters. It has no access to projects, versions or verification codes. Supply each function only its own pooled login.

Use a loopback URL such as `postgresql://studio_api@127.0.0.1:5432/studio` locally, with credentials set for your server. Supply the direct URL only to the two admin commands. On Neon use pooled URLs for the API and worker. Keep credentials out of command history and committed files. The [connection factory](../server/database.ts) verifies remote TLS and allows one connection per Lambda environment or three per local app pool. The idle timeout is 15 seconds while the process is running. Include frozen environments in capacity tests. The API runs no migrations at startup. Apply reviewed migrations in order and rerun grants before starting a new version. Never edit an applied file. Append its successor to the migration list.

Set up [Better Auth](AUTHENTICATION.md#configure-the-server) before running Studio. Missing PostgreSQL configuration stops startup.

### Idle behavior and limits

- Health and a signed-out session check do no SQL work. The first verified session creates the workspace. The dashboard has no polling timer.
- The [cleanup worker](../server/cleanup.ts) expires batches of up to 500 sessions, verification records, rate-limit keys and opening markers per table. Schedule it separately. Expiry is enforced on access even between sweeps.
- PostgreSQL requires `ENABLE_BEDROCK=true`, a nonempty `AI_PRICE_REVISION`, and positive integer `AI_ATTEMPT_MICROS` and `AI_DAILY_MICROS` to enable the model. Set both money values in millionths of the same currency. Use a conservative upper bound per provider attempt, including images. The ledger reserves that fixed amount on each attempt, including retries. Personal refunds leave the shared reservation in place. Visual review requires explicit opt-in on PostgreSQL.
- The [attempt migration](../server/003-attempts.sql) adds provider outcome and reported input and output tokens. Missing counts stay null. A missing receipt leaves the entire reservation in place. Reconcile estimates against real billing before launch.

### Test without cloud access

Set `TEST_DATABASE_URL` in the test process environment to a **disposable loopback** PostgreSQL 17 admin connection with permission to create databases and roles. Never use staging or production. Run `npm run check`, `npm test`, `npm run build` and `npm run test:e2e`. The [CI workflow](../.github/workflows/ci.yml) provides an isolated service. Each database fixture creates a random database, applies migrations and drops it on teardown. Workspace browser tests use a restricted login. All integration and browser tests require the test URL.

## Target configuration

- Both projects share the [region](https://neon.com/docs/introduction/regions) of their Lambda functions. Review data processing terms before accepting real data. Keep résumé fixtures synthetic and limit real sign-in data to consenting test identities. Pin the same supported PostgreSQL major across local tests, CI and both hosted environments.
- Use standard SQL and `pg`. Use the [pooled connection](https://neon.com/docs/connect/connection-pooling) for short application transactions and the direct endpoint for migrations and logical backups. Avoid session-level state on a transaction pool. Keep each transaction on one checked-out client.
- Follow [Neon’s Lambda guide](https://neon.com/docs/guides/aws-lambda) for server certificate and hostname verification. Validate the final driver settings with a wrong CA and hostname test. Keep credentials in separate managed secrets. Never expose a database URL to the client, PR jobs, logs or build artifacts.
- Limit pools per warm execution environment. Budget for concurrent API, auth, rendering, cleanup and rollout versions plus admin headroom. Test connection reuse after idle suspension and credential rotation. Bound connection, lock, statement and idle transaction times.
- Separate runtime, cleanup, backup and migration privileges. Revoke public schema creation. Use parameterized queries and reviewed, checksum-tracked migrations under a lock. Keep identity tables in their own schema. No schema creation at function startup.

## Free tier limits

[Neon plan reference](https://neon.com/docs/introduction/plans), checked 30 December 2026. Recheck before provisioning and promotion. The selected tier offers no private network or uptime SLA.

| Limit per project | What to measure and how to respond |
| --- | --- |
| 100 CU-hours per month | At 0.25 CU this covers 400 active hours. The database sleeps after five idle minutes. Avoid frequent SQL health checks, workspace creation on page views and minute-by-minute cleanup. Test the first save after sleep. |
| 1 GB PostgreSQL storage | Measure projects, threads, full snapshots, indexes and auth records. New writes needing space can fail. Preserve Undo and exports. Never silently prune history to fit. |
| 5 GB public egress per month | Track bytes returned to the API including versions, archives and backups. Page lists and read only necessary columns. Avoid downloading all project bodies for summaries. |
| Instant restore up to six hours or 1 GB of changes, whichever comes first | Test actual recoverable history. Keep separately protected backups and a deletion ledger. |

Compute or transfer exhaustion can suspend access until renewal or upgrade. Alert on projected exhaustion and at proposed 50% and 80% utilization. At 80% review paid capacity with the operator, pause nonessential work and restrict new signups if needed. Preserve capacity for existing users and recovery. Do not assume an automatic upgrade. Test a quota failure with synthetic faults before launch.

## First implementation checkpoint

1. The member flow checks verified ownership, revocation, stale saves and snapshots.
2. The PostgreSQL suite checks clean installation, upgrades, migration checksums, competing writers, duplicate turns, snapshot rollback, quota contention, concurrent first sign-ins, cleanup, export isolation and reconnects.
3. The workspace browser suite covers editing, reload, Undo and PDF export without AWS access. Confirm the same checks on GitHub Actions before promotion.
4. Complete the remaining [account linking and recovery checks](AUTHENTICATION.md#staging-results) in staging. Check Neon pooling and wake-up behavior in approved staging.

## Code and schema work

[Migration 004](../server/004-members.sql) adds the Better Auth user, account, session and verification tables. It retires the password bridge and removes the secondary workspace from row security. It disables prior owners without a verified binding, preserving their projects, versions and owner IDs. Do not attach a prior workspace by matching its email. Review any authorized import separately. The restricted runtime role cannot read retired identity metadata.

## Write rules

- **Each mutation** checks the authenticated owner and the expected row revision on the server. Use `UPDATE … WHERE id = $1 AND owner_id = $2 AND revision = $3 RETURNING revision` with `revision = revision + 1`. A missing or foreign project returns 404. A known stale owned revision returns 409 with the current recovery UI. A rename, chat, skip or proposal also bumps the row revision. Only a new résumé snapshot advances the user-visible version. The existing [whole-body check](../server/store.ts#L176) catches both kinds of writes.
- **One transaction per write** locks the active member and session, sets the transaction-local owner and checks the revision before saving.
- **Long model work** reserves a unique owner and turn key, request digest and expiring lease before calling AWS. Return the stored result on an exact replay. Reject reused keys with different input. Release locks before inference, email or rendering. Recheck session, lease and project revision before applying. A crash after an ambiguous provider call must surface a recoverable status without automatically billing again.
- **Quota changes** need awaited operations through [modelTurn.ts](../server/modelTurn.ts#L11), [app.ts](../server/app.ts#L348) and the orchestrator. Lock shared then personal counters consistently. Atomically reserve a conservative cost bound for each provider attempt, including retries. Use idempotent refunds for eligible personal turns only. Reconcile actual usage when available. Fail closed on unknown budget state.
- **Archive and cleanup** page through actual version rows in stable order, including gaps. Use a bounded consistent snapshot or restart on revision change. Avoid holding a database connection across a slow download. Run idempotent scheduled sweeps with a single elected worker, monitor oldest expired item. Add retention, consent and deletion jobs from [privacy](PRIVACY.md).
- **Tenant separation** stays in every query, including export, PDF, history and changes. Add [row-level security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) for owner-bound tables as defence in depth where feasible. Use non-owner runtime roles and transaction-local identity on the same client. Test pooled connection reuse across users, no identity, worker access and cascades. Never use a global mutable owner variable.

## Existing data

**Preferred path for an unreleased service.** Initialize a clean hosted database. Leave the developer's SQLite file, local account and private résumés on the original machine. A user can deliberately transfer a résumé via the existing editable JSON backup. That import creates a new project and does not transfer account credentials, history or all chats. A full account export is a different format. Do not advertise it as a restorable backup without an importer.

**If there are authorized existing users**, approve a separate migration window and prove this procedure in staging first.

1. Inventory only counts and schema versions. Confirm scope, rights and communication. Exclude expired guests, personal development data and fixtures. Quarantine unverified legacy accounts from automatic social or email sign-in.
2. Freeze writes and drain in-flight chat. Use the [SQLite backup utility](../server/backup.ts) to a new restricted encrypted location. Require its VERIFIED marker and rehearse a restore. Never copy a lone live WAL database file.
3. Read the snapshot in isolation. Migrate owners, projects, snapshots and usage in dependency order with a checkpointed, repeatable importer. Preserve IDs, UTC days and daily totals including retries. Exclude sessions, OTPs and password material from hosted accounts. Require proof of the old password in an isolated legacy flow plus fresh verification of the destination identity before issuing a short-lived, one-use claim. If unavailable, leave that workspace locked for assisted recovery.
4. Reconcile per-owner counts, ownership, latest résumé vs snapshot, thread IDs, messages, links, jobs, pending changes, timestamps and usage. Compare canonical content in the restricted runner. Report counts and mismatches only. Rerun the importer and verify no duplicates. Test two accounts, a guest, PDF export, history, undo, stale write and archive.
5. Before reopening writes, a failed check means stop and return to the unchanged source. After PostgreSQL accepts writes it is authoritative. Roll back to a compatible application against PostgreSQL or fix forward. Never switch back to a stale SQLite copy. Retire encrypted migration material on the approved schedule.

## Database interruption

On connection loss, discard broken clients, reconnect with bounded backoff and jitter, and keep unsaved input available. Read the committed turn ID or revision before retrying an uncertain write. Never replay an AI request blindly. For a suspended project, stop retry loops, explain the interruption and alert the operator.

Rehearse cold wake-up and loss of connectivity with two active editors. Verify the last acknowledged version, session continuity, usage counters and absence of duplicate turns. Measure time to recovery and confirm no local database was created.

## Backup and recovery drill

The earlier proposal of 15 minutes of data loss and four hours to recover remains unproven. Agree on achievable objectives and retention before launch. The short Neon history cannot substitute for a separately recoverable backup. Set an encrypted logical backup schedule, independent restricted destination, access policy and expiry consistent with those objectives. Include backup traffic in the quota forecast. If the drill misses the agreed targets, change tier or design before accepting real data.

1. Test before launch, after migration or backup changes and monthly during beta. Monitor backup age and failed jobs. Record the incident start, selected recovery point and compatible application and schema versions. Freeze writes.
2. Restore to an isolated database with fresh credentials, restricted access and no outgoing email, AI or public traffic. Rehearse both recent point-in-time recovery and a logical backup beyond the provider window. Keep production copies out of staging.
3. Revoke all restored sessions, pending handoffs and codes. Replay withdrawals and erasures from a small independent, encrypted ledger kept beyond the oldest restorable copy. Reconcile usage reservations. Verify ownership, constraints, latest revisions, export and deletion with synthetic probes.
4. Update the connection secrets, refresh pools and verify the recovered application before reopening. Record measured data loss, elapsed time and disposal dates. Keep the former database isolated until signed off.
