# Udbhavi Studio release notes

## Private staging sign-in · 30 December 2026

- [PR #8](https://github.com/LokeshGoswami2003/udbhavi-studio/pull/8) added temporary browser access to staging and publication of a changed social configuration even when the Lambda ZIP is unchanged.
- The [staging-only release](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52783505233) enabled Google, GitHub and LinkedIn. The operator confirmed sign-in. [Provider checks](AUTHENTICATION.md#staging-results) record redirect, cancellation, account linking and token retention results.
- The [operations handbook](OPERATIONS.md) consolidates the current deployment process and recovery instructions. Production remains on the earlier approved build.

## First private production release · 30 December 2026

- Studio moved to PostgreSQL 17 and [Better Auth](AUTHENTICATION.md). Google, GitHub and LinkedIn sign-ins reached the same workspace locally using a matching verified email address.
- The API, PDF preview and scheduled cleanup now run on separate Lambda functions. Staging and production each have a dedicated Neon Free database. The earlier [disposable test](TEMPORARY-STAGING.md#singapore-smoke-test) was removed after verification.
- GitHub Actions now deploys passing builds from `main` to staging automatically. The owner approved [the first promotion](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52756126219) of `96591df` to production. Both environments passed [post-deployment checks](DELIVERY.md#first-production-promotion). Staging also passed a rollback and recovery rehearsal on the prior build.

Both environments remain private. PR #9 enabled [one-inbox email codes](AUTHENTICATION.md#private-staging-email-codes) on staging after a separate configuration update. The [Bedrock option](DELIVERY.md#private-staging-bedrock) is limited to private staging. Public sign-in remains blocked. See the [remaining launch work](ROLLOUT.md#implementation-order).

## Chat connection cleanup · 29 December 2026

Studio now releases the response stream as soon as it receives the saved project or a final error, even if the server leaves the connection open. A [regression test](../tests/app.test.ts) checks that both outcomes reach the caller unchanged and that cleanup sends no extra requests.

## Pre-deployment cleanup · 29 December 2026

- The editor loads import parsing on demand and reuses PDF text lookups. In a local 140-link benchmark, prioritizing links took about 3 ms, down from 247 ms, with the same links in the same order. This measures link selection alone.
- The production build separates the editor (215 kB) from its reusable runtime (310 kB), before compression. Only hashed assets receive a one-year immutable cache lifetime. HTML and public template files retain their previous cache rules.
- Blocked or full browser storage no longer interrupts startup or server saves. Preferences and failed-request drafts may still be lost on reload when storage is unavailable.
- Guest creation now commits the user, project, initial version and session together. If any write fails, SQLite rolls back all four. PDF dispatch failures release the queue, and visual review finishes cleanup before sending its single reply.
- Removed unused styles and enabled TypeScript checks for unused locals and parameters. Each workspace browser test gets its own guest allowance. Production limits are unchanged.

The extended local suite at `02f35e7` included tests outside the repository. See [tracked checks](SHOWCASE.md#tracked-automated-checks-in-this-repository) for the clean checkout. Local verification passed with `npm run check`, 236 tests via `npm test`, `npm run build` and 70 Chrome tests via `npm run test:e2e`. The production dependency audit reported no known vulnerabilities. Browser tests used simulated model responses. Live Kimi and deployment were outside this check.

Run `npm run check:release -- studio.tar.gz` alongside the matching build so the checker can also verify lazy imports, fonts and the PDF worker. The complete archive passed. Separate test archives missing the runtime or PDF worker both failed as expected. Without a matching local build, the checker can verify browser assets referenced directly by the archived HTML but cannot enumerate every lazy dependency.
