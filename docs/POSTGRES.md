# Neon PostgreSQL and data migration

[Launch plan](ROLLOUT.md) · Phase 1 · Implementation pending

Use Neon Free PostgreSQL for hosted Studio. Local development still runs on SQLite. Start with disposable PostgreSQL for development and CI so database work can proceed without cloud credentials. Lambda must never open a local SQLite file. A missing connection must stop hosted writes and preserve the browser draft.

## Target configuration

- Confirm the [region](https://neon.com/docs/introduction/regions) and data processing terms before provisioning. Singapore is proposed. Use separate staging and production projects with distinct credentials and synthetic staging data. Pin the same supported PostgreSQL major across local tests, CI and both hosted environments.
- Use standard SQL and `pg`. Use the [pooled connection](https://neon.com/docs/connect/connection-pooling) for short application transactions and the direct endpoint for migrations and logical backups. Avoid session-level state on a transaction pool. Keep each transaction on one checked-out client.
- Follow [Neon’s Lambda guide](https://neon.com/docs/guides/aws-lambda) for server certificate and hostname verification. Validate the final driver settings with a wrong CA and hostname test. Keep credentials in separate managed secrets. Never expose a database URL to the client, PR jobs, logs or build artifacts.
- Limit pools per warm execution environment. Budget for concurrent API, auth, rendering, cleanup and rollout versions plus admin headroom. Test connection reuse after idle suspension and credential rotation. Bound connection, lock, statement and idle transaction times.
- Separate runtime, cleanup, backup and migration privileges. Revoke public schema creation. Use parameterized queries and reviewed, checksum-tracked migrations under a lock. Keep identity tables in their own schema. No schema creation at function startup.

## Free tier limits

[Neon plan reference](https://neon.com/docs/introduction/plans), checked 30 December 2026. Recheck before provisioning and promotion. The selected tier offers no private network or uptime SLA.

| Limit per project | What to measure and how to respond |
| --- | --- |
| 100 CU-hours per month | At 0.25 CU this covers 400 active hours. The database sleeps after five idle minutes. Avoid frequent SQL health checks, guest creation on page views and minute-by-minute cleanup. Test the first save after sleep. |
| 1 GB PostgreSQL storage | Measure projects, threads, full snapshots, indexes and auth records. New writes needing space can fail. Preserve Undo and exports. Never silently prune history to fit. |
| 5 GB public egress per month | Track bytes returned to the API including versions, archives and backups. Page lists and read only necessary columns. Avoid downloading all project bodies for summaries. |
| Instant restore up to six hours or 1 GB of changes, whichever comes first | Test actual recoverable history. Keep separately protected backups and a deletion ledger. |

Compute or transfer exhaustion can suspend access until renewal or upgrade. Alert on projected exhaustion and at proposed 50% and 80% utilization. At 80% review paid capacity with the operator, pause nonessential work and restrict new signups if needed. Preserve capacity for existing users and recovery. Do not assume an automatic upgrade. Test a quota failure with synthetic faults before launch.

## First implementation checkpoint

1. Add tests for existing ownership, guest expiry, version and usage behavior before moving SQL. Isolate all application calls behind the same asynchronous contract.
2. Add the initial schema and migration runner. Test both clean installation and upgrade from the previous fixture schema when available. Keep the app buildable throughout.
3. Run against a disposable PostgreSQL service in GitHub Actions. Exercise concurrent saves across separate clients, duplicate turns, a failed snapshot rollback, quota contention, competing transfers, guest cleanup and export isolation. Verify full document and history fidelity after reopening.
4. Demonstrate a local end-to-end edit, reload, Undo and PDF export without AWS access. Move to [authentication](AUTHENTICATION.md) after these pass. Check Neon pooling and wake-up behavior in approved staging.

## Code and schema work

The current [store](../server/store.ts#L40) opens synchronous SQLite. [API handlers](../server/app.ts#L221) run additional SQL directly. Add an asynchronous storage interface before porting queries. Use a common contract suite during the transition. Decide whether to keep the local SQLite adapter before removing support. Move session lookup, guest creation, dashboard, archive, health, deletion, history, version restore, quota and cleanup behind it. Remove direct `store.db` use from request handlers and [process shutdown](../server/index.ts).

| Current state | Proposed hosted representation | Invariant |
| --- | --- | --- |
| `users` with optional email and scrypt material | `owners` with stable UUID, explicit kind, status, expiry and unique nullable auth-user reference. Separate library user, account, session and verification tables. | One member per auth user. Deleting a provider link can never cascade into deleting a résumé. |
| `sessions` | Separate expiring guest token digests and revocable library member sessions. Include pending handoff and purpose-limited verification records. | Guest cleanup tests kind and expiry under lock. Never infer ownership from email. |
| `projects` text JSON | UUID, owner FK, title, JSONB body with résumé and threads, independent integer `revision`, `updated_at` and optional copy-turn ID. | Owner index on `(owner_id, updated_at DESC, id)`. One copy per owner and copy-turn ID. Retain existing project, message and thread IDs. |
| `versions` | Project FK, version, reason, timestamp and immutable résumé JSONB. Primary key `(project_id, version)`. | Snapshot and visible save commit together. Undo creates a new version. Owner-check through the project. |
| `usage` and `daily_attempts` | Preserve personal turns and global attempts by UTC day. Add reservation IDs, outcome, token units, price revision and actual/estimated cost. | No duplicate charges on a known completed turn. Aggregate spend survives deletion. No prompt or résumé data in usage rows. |
| Process memory | Database-backed turn claims, shared auth/abuse limits and expiring handoffs. Keep the render queue and layout cache disposable. | A restart cannot grant quota, duplicate a copy or strand a lock. |

Keep threads in JSONB initially to avoid changing the product model during cutover. Replace SQLite `json_each`, `json_extract`, `rowid`, positional bindings and `BEGIN IMMEDIATE` explicitly. Convert epoch milliseconds to UTC timestamps, mapping back to existing wire types. Validate nested schemas and preserved order. Compare decoded values, never JSON key order. Add explicit fields for sample status, with a parity test for an edited sample. Track row size and split messages out later if measured write amplification warrants it.

## Write rules

- **Each mutation** checks the authenticated owner and the expected row revision on the server. Use `UPDATE … WHERE id = $1 AND owner_id = $2 AND revision = $3 RETURNING revision` with `revision = revision + 1`. A missing or foreign project returns 404. A known stale owned revision returns 409 with the current recovery UI. A rename, chat, skip or proposal also bumps the row revision. Only a new résumé snapshot advances the user-visible version. The existing [whole-body check](../server/store.ts#L176) catches both kinds of writes.
- **One transaction, one checked-out client** for each save plus snapshot, copy, transfer or reservation. Always roll back and release on error. [node-postgres transaction guidance](https://node-postgres.com/features/transactions). For create/transfer lock affected owners in stable order, revalidate session and consent, recount against the 30-project cap, move projects and consume the one-use claim. Keep library session rotation after commit idempotent. A broken return must resume the same completed transfer.
- **Long model work** reserves a unique owner and turn key, request digest and expiring lease before calling AWS. Return the stored result on an exact replay. Reject reused keys with different input. Release locks before inference, email or rendering. Recheck session, lease and project revision before applying. A crash after an ambiguous provider call must surface a recoverable status without automatically billing again.
- **Quota changes** need awaited operations through [modelTurn.ts](../server/modelTurn.ts#L11), [app.ts](../server/app.ts#L348) and the orchestrator. Lock shared then personal counters consistently. Atomically reserve a conservative cost bound for each provider attempt, including retries. Use idempotent refunds for eligible personal turns only. Reconcile actual usage when available. Fail closed on unknown budget state.
- **Archive and cleanup** page through actual version rows in stable order, including gaps. Use a bounded consistent snapshot or restart on revision change. Avoid holding a database connection across a slow download. Run idempotent scheduled sweeps with a single elected worker, monitor oldest expired item and ensure a second worker cannot delete a newly upgraded guest. Add retention, consent and deletion jobs from [privacy](PRIVACY.md).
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
