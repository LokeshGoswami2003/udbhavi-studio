# Udbhavi Studio release notes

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
