# Udbhavi Studio · Showcase & engineering story

Udbhavi Studio is a conversational résumé workspace built around one idea: **talking to a résumé coach should feel as simple as chatting with a friend, while every change updates a real, trustworthy PDF right beside you.**

This guide collects what the product does, how it is architected, the real-world challenges uncovered during iterative user acceptance testing (UAT), the engineering fixes that resolved them, and a short script for demoing the app.

[README](../README.md) · [Architecture plan](PLAN.md) · [Hosted rollout](ROLLOUT.md) · [Legacy runbook](DEPLOYMENT.md) · [Credential boundaries](ACCESS.md)

---

## Elevator pitch

Most AI résumé builders either drown first-time applicants in complex forms and scores, or behave like black-box chat windows where you can't tell what the AI actually changed—or whether it invented experience.

Udbhavi Studio combines:

- **Plain-language coaching** — Start from rough notes, an existing PDF/Word/text file, a job description, or a blank slate. No technical jargon, no fake "ATS score", no intake-form interrogation.
- **WYSIWYG PDF authority** — PDFKit renders the real downloadable PDF with embedded fonts, and PDF.js displays those exact bytes live in the browser.
- **Truthful, reversible edits** — Server-side validation checks every proposed change against the applicant's own evidence, protects originals when making job-specific copies, records every save as a version, and keeps **Undo / Redo** and **Past versions** one tap away.
- **Editing without AI** — Signed-in members can import, edit, preview, export PDF, Word and JSON files, and run on-device OCR with Bedrock disabled.

---

## Capabilities at a glance

| Area | What users get |
| --- | --- |
| **Onboarding** | A verified account opens a conversational welcome screen for goals, rough notes, pasted résumés and job postings. |
| **Import & OCR** | Local browser extraction for PDF, DOCX, TXT, and Studio JSON backups (up to 5 MB / 12 pages); on-device English Tesseract OCR for scanned PDFs; original-PDF side-by-side comparison; link ownership recovery |
| **Live PDF workspace** | 12 curated templates across career stages, live Fit page / Fit width / zoom viewer, click-to-edit bullets, highlight-to-ask PDF selections, **Text view** (`ReadingView`) for comfortable phone reading |
| **AI Coach (optional Bedrock Kimi K3.1)** | Streaming progress milestones with cancellation, natural-language multi-step edits, **Ask first** review mode vs. **Auto-save** with Undo, **My goal & tone** per-chat note, **Ready to send?** review, visual layout critique using masked page images |
| **Job-specific tailoring** | **Make a copy for a job** with company-first naming (`Company · Role`), attached job context (up to 12,000 chars), **See how I match** with verified posting excerpts, **Put my best points first** bullet prioritization, **Try a new summary** preview |
| **Export & safety checks** | PDF export matching the preview, Word (`.docx`) export with pagination rules, portable JSON backups, local **Check text & order** PDF.js readability & link check (no model call), Japanese fallback font + glyph coverage warnings |
| **Version control** | Immutable PostgreSQL version snapshots, word-level diff highlights, **Undo / Redo** via button or chat, **Past versions → Compare** with single-section restore, multi-tab stale-save conflict protection (`409`) |
| **Accessibility & mobile** | Responsive **Chat / Edit / Preview** phone tabs, sticky mobile approval bar above composer, collapsible layout filters & advanced measurements, modal opener focus restoration, simple **Spoken languages** editor |

---

## Architecture overview

```mermaid
flowchart LR
  Input[PDF / DOCX / TXT / JSON / Notes] --> Browser[Browser extraction & OCR]
  Browser --> UI[React + Vite workspace]
  UI -->|Same-origin API & cookie| API[Express 5 API]
  API -->|Owner, version & revision checks| DB[(PostgreSQL + immutable versions)]
  API --> Queue[Render worker queue]
  Queue --> PDF[PDFKit + embedded fonts]
  PDF --> Bytes[PDF bytes & layout metrics]
  Bytes --> Viewer[PDF.js live canvas & text layer]
  UI --> DOCX[Client-side DOCX builder]
  API --> Local[Rule-based offline coach]
  API -->|Opt-in, quotas & turn budget| Model[Bedrock Converse · Kimi K3.1]
  Model --> Guard[Validation, evidence & copy guards]
  Guard --> Queue
  Guard --> API
```

For the hosted architecture, see the [API, preview and cleanup functions](AWS-ROLLOUT.md#hosted-architecture). Both private environments passed synthetic session checks. Staging supports social sign-in, restricted email codes and an optional [Bedrock configuration](DELIVERY.md#private-staging-bedrock). Production keeps these features off.

### Module map

| Layer | Key files | Responsibility |
| --- | --- | --- |
| **UI (`client/`)** | [main.tsx](../client/main.tsx), [Home.tsx](../client/Home.tsx), [Start.tsx](../client/Start.tsx), [components.tsx](../client/components.tsx), [ChatExtras.tsx](../client/ChatExtras.tsx), [Coach.tsx](../client/Coach.tsx), [Workbench.tsx](../client/Workbench.tsx), [Preview.tsx](../client/Preview.tsx), [DocumentProof.tsx](../client/DocumentProof.tsx) | Welcome flow, dashboard, template gallery, chat & approval controls, manual editor, formatting modal, live PDF & reading view |
| **Import / export (`client/`)** | [importLines.ts](../client/importLines.ts), [importText.ts](../client/importText.ts), [pdfText.ts](../client/pdfText.ts), [scan.ts](../client/scan.ts), [ImportReview.tsx](../client/ImportReview.tsx), [OriginalPdf.tsx](../client/OriginalPdf.tsx), [LinkPlacement.tsx](../client/LinkPlacement.tsx), [PdfCheck.tsx](../client/PdfCheck.tsx), [docxExport.ts](../client/docxExport.ts), [recovery.ts](../client/recovery.ts) | Local parsing, Tesseract OCR, side-by-side import review, link assignment, local PDF text/link check, DOCX generation, per-tab failed-request recovery |
| **Server API (`server/`)** | [index.ts](../server/index.ts), [app.ts](../server/app.ts), [auth.ts](../server/auth.ts), [postgres.ts](../server/postgres.ts), [turnMetrics.ts](../server/turnMetrics.ts) | HTTP routes, NDJSON chat streaming, sessions & accounts, PostgreSQL persistence and atomic version snapshots, daily/shared quotas, content-free timings |
| **AI & safety (`server/`)** | [orchestrator.ts](../server/orchestrator.ts), [assistant.ts](../server/assistant.ts), [agent.ts](../server/agent.ts), [conversation.ts](../server/conversation.ts), [modelTurn.ts](../server/modelTurn.ts), [jobReview.ts](../server/jobReview.ts), [visualReview.ts](../server/visualReview.ts), [design.ts](../server/design.ts), [quality.ts](../server/quality.ts), [coaching.ts](../server/coaching.ts), [passage.ts](../server/passage.ts) | Bedrock ToolLoopAgent adapter, prompts, copy/destination routing, evidence & exclusion validators, retry/throttle handling, job-fit & visual critique, offline coaching |
| **PDF rendering (`server/`)** | [pdf.ts](../server/pdf.ts), [pagination.ts](../server/pagination.ts), [typography.ts](../server/typography.ts), [renderQueue.ts](../server/renderQueue.ts), [renderWorker.ts](../server/renderWorker.ts) | Worker-isolated PDFKit rendering, single-pass layout measurements, whole-entry page balancing, embedded font metrics & glyph checks |
| **Shared contracts (`shared/`)** | [resume.ts](../shared/resume.ts), [chat.ts](../shared/chat.ts), [contact.ts](../shared/contact.ts), [job.ts](../shared/job.ts), [pdfCheck.ts](../shared/pdfCheck.ts), [pdfDesign.ts](../shared/pdfDesign.ts), [importReview.ts](../shared/importReview.ts), [templates.ts](../shared/templates.ts), [coaching.ts](../shared/coaching.ts), [coachChips.ts](../shared/coachChips.ts), [guide.ts](../shared/guide.ts) | Zod schemas, approval/refusal parsing, contact token splitting & URL normalization, job-posting detection & naming, template metadata, PDF design metadata |
| **Operations (`infra/`, `scripts/`)** | [ci.yml](../.github/workflows/ci.yml), [release.yml](../.github/workflows/release.yml), [deploy.yml](../.github/workflows/deploy.yml), [activate.sh](../infra/activate.sh), [studio.service](../infra/studio.service), [Caddyfile.example](../infra/Caddyfile.example), [check-release.mjs](../scripts/check-release.mjs), [smoke-resume.mjs](../scripts/smoke-resume.mjs), [templates.mjs](../scripts/templates.mjs) | SHA-pinned CI/CD, OIDC Lambda delivery with health checks and rollback, archived EC2 scripts, release/secret scanner, thumbnail generator, opt-in paid Bedrock smoke check |

---

## Challenges faced & how we solved them

Over multiple end-to-end UAT rounds (using fictional applicants across first-time job seekers, career changers, retail returners, students, and senior engineers), real usage exposed subtle trust, UX, AI-reliability, and document-fidelity issues. Below is the complete record of the hardest problems and the engineering fixes behind them.

### 1. Protecting original résumés from wrong-document writes

- **Challenge:** Early chat flows let the model decide whether to edit the open résumé or create a copy. Under Auto-save, asking to *"rewrite my summary in a second version, leave this one alone"* or approving *"apply it to the second version only"* could silently modify the original résumé—even when the model replied confirming it had edited the copy. In the opposite case, saying *"for this copy"* inside an existing job copy could spawn an unwanted third document, and a copy streaming response without text deltas previously crashed client parsing.
- **Root causes:** Destination resolution lived in prompt text instead of deterministic server code; `copyPlan` treated `"copy"` too broadly; streamed copy creation didn't guarantee a clean JSON fallback; and receipts didn't name the saved document or version.
- **Fixes:**
  - Moved destination decisions to the server ([conversation.ts](../server/conversation.ts), [app.ts](../server/app.ts)): `clarifyDestination` asks once when a destination is ambiguous (without trapping follow-up advice questions), `copyPlan` creates a separate résumé atomically with idempotent `copyTurn` recovery, and `"for this copy"` / `"two alternative phrasings"` stay inside the active document.
  - Added `savedTitle` to applied/redone messages, explicit preview/saved receipts naming the exact document and version, and **Ask first** protection for cross-document/deletion edits.
  - Fixed streaming copy responses when no text deltas are emitted, verified by [app.test.ts](../tests/app.test.ts).
  - Deduplicated copy titles in [store.ts](../server/store.ts) (`Company (2) · Role`, `Company (3) · Role`) and switched to company-first naming via [job.ts](../shared/job.ts).

### 2. Stopping AI hallucinations, denied tools, and private detail leaks

- **Challenge:** Controlled bad-model tests and rough-notes drafts showed that fluent outputs could slip through with unmentioned tools (e.g. Excel, Zoho, HubSpot), explicitly denied skills (e.g. COBOL), invented duties (*"supervised the store and approved payroll"*), fabricated currency amounts, desired future job titles inside past roles, relative dates (*"Last year"*), or private details the applicant asked to omit (e.g. caregiving leave). Conversely, strict literal checks rejected natural phrasing like *"cash handling"* from *"handled cash"* or *"Summer Intern"* from *"summer intern"*, or crashed a whole draft when one field failed.
- **Fixes:**
  - Separated exclusions, denials, and desired goals from positive work evidence via `workEvidence`, `exclusions`, and `checkDuties` in [agent.ts](../server/agent.ts). Never echo private exclusions back in review warnings.
  - Expanded `checkTools` to detect named tools, verb-introduced capitalized tools, CamelCase names, and acronyms, returning clear refusal messages naming the blocked tool.
  - Kept partial drafts alive in `compileDraft`: unsupported lines are omitted calmly with word-boundary-truncated quotes and ellipses while keeping proven work, dates, links, and contact details intact.
  - Added `relativeDate` detection so terms like *"last year"* are left blank and turned into a single confirmation question before a send-ready verdict.
  - Preserved natural word-form inflections (`handling` ↔ `handled`, `closing` ↔ `close`, `CSV` / `CSVs`), enabled `allowInflection` in `compileEdits`'s `checkSkills` (matching `compileDraft`), included offending terms in internal `ScopeConflict` repair feedback, and updated `editRules` in [assistant.ts](../server/assistant.ts) to reuse existing résumé words/standard headings instead of inventing category labels.
  - Title-cased all-lowercase names, roles, and job titles in casual drafts without altering mixed-case names or acronyms.

### 3. Making approvals & conversations feel natural (like chatting)

- **Challenge:** The same phrase (*"yes, use that"*) behaved differently across chats. Models sometimes wrote a proposed skills section or summary inside prose (`edits: []`) while promising to wait for approval—so typing *"yes, use that"* did nothing. Pasting a job ad alone on the Welcome screen burned an AI turn on a nearly empty title-only draft and lost the job context. Long expressions of uncertainty sent guests straight to Sign in instead of asking a helpful first question. Local fallback replies sometimes showed a `Kimi` badge, raw `**Markdown**`, internal wording like *"supplied rows"*, or invented UI buttons like *"Page break before"*.
- **Fixes:**
  - Unified typed consent and button clicks around `reviewDecision` in [chat.ts](../shared/chat.ts) (`"yes, use that"`, `"Looks good, apply it!"`, `"No, keep the original"`), while keeping bare `"yes"`, questions, and compound edits conversational.
  - Added `proposalPlan` in [orchestrator.ts](../server/orchestrator.ts) to recover single labeled prose proposals (including `:\n`-prefixed blocks) while stripping trailing approval/sign-off sentences so they never enter a résumé field.
  - Added `partialIntroduction` fallback so detailed introductions that either fail validation or ask for a missing role title with zero edits still surface verified name, email, and spoken languages as a reviewable preview while preserving the coach's question.
  - Added `isPostingOnly` in [job.ts](../shared/job.ts): job ads pasted on Welcome or Notes use zero AI calls to avoid creating a blank draft, ask for one related task first, and optionally attach the posting to the saved chat with explicit consent.
  - Made short and long uncertainty phrasings behave identically on [Home.tsx](../client/Home.tsx) and fixed Escape dismissal so dismissing sign-in doesn't expose a second notes dialog.
  - Credited replies as `Kimi` only when the provider was actually called (`usedModel`), labeling local replies as `Studio`; intercepted unsupported page-break commands locally; stripped raw `**bold**` and replaced `"supplied rows"` with `"your résumé"`.

### 4. Real PDF fidelity, contact formatting, and link preservation

- **Challenge:** Real-world PDFs and Word documents often glue city, email, phone, and profile URLs into one run, wrap URLs across line breaks, repeat visible labels (e.g. `LinkedIn` twice with no clickable `mailto:` link), use bare `github.com/user/repo` strings without `https://`, or share identical labels for a profile and multiple project repositories. Image-only scanned PDFs have no text layer at all.
- **Fixes:**
  - Centralized contact parsing and URL generation in [contact.ts](../shared/contact.ts) (`contactItems`, `contactURL`, `normalizeGithubUrl`, `linkKey`), splitting tokens safely, rejoining wrapped URLs even with spaces before separators, deduplicating redundant profile labels, and keeping `mailto:` and `tel:` clickable in both PDFKit and DOCX exports.
  - Updated [PdfCheck.tsx](../client/PdfCheck.tsx) to verify `mailto:` and `tel:` annotations alongside web URLs.
  - Kept PDFKit single-pass measurements authoritative for preview, export, fit checks, and whole-entry page balancing (`pagination.ts`). Embedded BIZ UDPGothic fallback fonts for Japanese scripts and added glyph coverage warnings before export.
  - Added on-device Tesseract OCR ([scan.ts](../client/scan.ts)) and a side-by-side **Original PDF** viewer ([OriginalPdf.tsx](../client/OriginalPdf.tsx)) so raw scanned files never leave the browser.
  - Embedded sanitized `StudioDesign` metadata inside exported Studio PDFs so re-importing preserves template choices and renamed custom sections.

### 5. Word (`.docx`) pagination parity

- **Challenge:** One tailored engineering résumé fit cleanly on one page in Studio's preview and PDF export, yet Microsoft Word pushed just the *Languages* heading and list onto page two.
- **Fixes:** Added `<w:keepLines/>` and `<w:keepNext/>` rules in [docxExport.ts](../client/docxExport.ts) so headings and entry headers stay bound to their content, tightened section/bullet spacing and margins slightly without sacrificing legibility, and added a clear note in the export dialog stating that page counts refer to the PDF because Word may reflow text depending on local fonts and printers. Re-verified four regenerated DOCX exports in desktop Microsoft Word 16.0: all fit on one page with every expected link preserved.

### 6. Cost safety, throttling, daily limits, and recovery

- **Challenge:** Internal repair/visual-review calls initially drained the applicant's personal daily allowance. Wrapping every HTTP `429` in `ProviderThrottle` dropped `resetAt`, turning daily-limit errors into retry loops. Exhausting the shared 50-call pool showed the same message as a personal cap—confusing applicants who had used only a few turns. Dropped requests or validation failures previously forced applicants to retype long messages.
- **Fixes:**
  - Charged the personal 10-turn/day allowance once per turn while counting internal repairs and visual reviews only toward the shared `AI_SHARED_DAILY_CALLS` budget (default `50`), logging `shared_ai_usage` at 80% and 100% capacity in [store.ts](../server/store.ts).
  - Guarded `ProviderThrottle` in [modelTurn.ts](../server/modelTurn.ts) with `error.resetAt === undefined` so daily limits pass their reset time straight through without retrying.
  - Distinguished `sharedLimit` vs. personal daily limit in UI messages and cleared `studio:limit` cleanly when `resetAt` expires or on sign-out.
  - Added turn IDs, `thread.revision`, optimistic concurrency (`409` stale-write protection with local download option), per-tab failed-request recovery ([recovery.ts](../client/recovery.ts)), and a `retryable` flag so blind **Retry** appears only for transient errors.

### 7. Simplifying the UI, mobile layout, and accessibility

- **Challenge:** Early screens were dense—especially at 320–390 px. Approval buttons could hide behind the mobile composer, toast notices overlapped the composer, template filters crowded out thumbnails at 320 px, guests clicking **Editor** on mobile saw an empty Chat sign-in prompt, adding spoken languages manually required a full work-entry form, and closing dialogs lost keyboard focus.
- **Fixes:**
  - Focused desktop navigation on **Chat** and **Edit** (plus **Preview** on phones) and moved backups/JSON editing under **Résumé actions → Advanced**.
  - Added a sticky `.mobile-decision` approval row above the mobile composer (hiding duplicate card footers), floated mobile toasts cleanly above the composer, tightened the Chat tools menu on short desktop viewports, and collapsed technical layout details behind **Details**.
  - Collapsed template category filters behind **Filter layouts** in [Start.tsx](../client/Start.tsx), collapsed advanced spacing/margin selects behind **Adjust text size, spacing and margins**, and added a 2-column mobile gallery grid.
  - Added a single **Spoken languages** input in [components.tsx](../client/components.tsx) with an optional escape hatch for structured entries.
  - Routed guests with empty chats directly to **Edit**, restored keyboard focus to the exact `modalOpener` element on close, added a visually hidden `<h1>` and `ReadingView` fallback heading, and aligned `aria-labelledby`/`aria-description` labels with visible text.

### 8. Honest visual-request handling

- **Challenge:** Asking *"make the page look less empty"* on a sparse one-page résumé nudged fill height from only ~48% to ~49%—spending a layout change with negligible visual impact.
- **Fixes:** Added a minimal-improvement guard in [orchestrator.ts](../server/orchestrator.ts): when a single page is under 65% full and spacing alone moves it by less than 5 percentage points, Studio keeps the original layout/wording, reassures the user that a short page is fine, and invites one more real example instead of padding with invented facts.

---

## Project timeline

| Commit | Date | Milestone |
| --- | --- | --- |
| `e8e78e7` | 2026-12-25 | Initial Udbhavi Studio: reviewable edits, live PDFKit/PDF.js workspace, local accounts, SQLite snapshots, CI/deploy workflows |
| `8b0bd74` | 2026-12-25 | Guided résumé setup, 12-template gallery with thumbnails, edits verified against measured PDF layout |
| `cd4a396` | 2026-12-28 | Full conversational editor, streaming Bedrock Kimi K3.1 orchestration, masked visual review, DOCX export, OCR, job-fit & readiness checks |
| `7c57955` | 2026-12-28 | Simplified résumé actions, click-to-edit PDF coaching, mobile polish |
| `b071065` | 2026-12-28 | Preserved profile & project links through Kimi imports, draft review polish |
| `70270ce` | 2026-12-28 | Server-enforced copy safety, natural approvals, factual guards, single personal charge per turn, `ReadingView`, daily-limit `resetAt` fix |
| `15d7253` | 2026-12-29 | Rough-notes tolerance, design requests, version history improvements, mobile polish |
| `7919bba` | 2026-12-29 | Fixed streaming job-copy crash, clarified draft feedback, UX polish |
| `a887d0a` | 2026-12-29 | Preserved casual internships, CSV stems, and title casing in rough-notes drafts |
| `2c1479d` | 2026-12-29 | Resolved remaining UAT trust, destination, export, Word pagination, accessibility, shared-limit & skills-rewrite findings; added `smoke-resume.mjs` and `shared/job.ts` |
| `9e94df4` | 2026-12-29 | Mobile toast placement above composer, Welcome checkbox spacing, short-screen Chat tools menu, word-boundary truncation with ellipsis on skipped quotes |
| `02f35e7` | 2026-12-29 | [Pre-deployment cleanup](RELEASE-NOTES.md) covering import performance, browser caching, guest sessions, PDF worker recovery and archive verification |
| `441819d` | 2026-12-30 | PostgreSQL 17 and verified member workspaces with Better Auth |
| `37e3b0d` · `d5436f6` | 2026-12-30 | Three Lambda handlers and a [disposable staging rehearsal](TEMPORARY-STAGING.md#singapore-smoke-test) with verified teardown |
| `4734abe` · `b2f3d5b` | 2026-12-30 | GitHub OIDC delivery, [staging rollback and recovery](DELIVERY.md#earlier-staging-rehearsal) |
| `96591df` | 2026-12-30 | [First private production promotion](DELIVERY.md#first-production-promotion) after automatic staging and owner approval |

---

## 5-minute showcase / demo script

Run the demo locally with fictional details and configured sign-in. The AI steps require an enabled provider. Public sign-in remains closed. See [private staging access](AUTHENTICATION.md#renew-private-browser-access).

1. **First impression (30 s):** Sign in with a new test account. Show the simple ChatGPT-style Welcome prompt, paste a job posting by itself to show zero-waste posting detection (asks for one related task instead of making an empty résumé), then click **Explore sample**.
2. **Live PDF + plain-English editing (60 s):** Point out **Chat** and **Edit** beside the real PDF (no raw LaTeX or scores). Highlight a bullet in the PDF → **Ask about selection** or click a line → **Improve**. Compare **Original** vs. **Revised** highlights and hit **Apply change**, then **Undo**.
3. **Rough-notes drafting & trust guardrails (60 s):** Open **Start from rough notes** and paste a casual paragraph containing one real role, spoken languages, one denied tool (*"never used Excel"*), and a private note (*"leave family stuff off"*). Show that the draft keeps only proven work, omits the denied tool and private detail, and surfaces one simple follow-up question.
4. **Job-specific tailoring without touching the master (60 s):** Open **Chat tools → Add job description**, choose **Make a copy for this job**, and show the company-first title (`Company · Role`). Run **See how I match** → expand **How your experience matches** to show grounded quotes. Run **Try a new summary** and confirm the original résumé stayed at version 1.
5. **Templates, mobile view & safe exports (60 s):** Open the 12-template gallery (notice **Filter layouts** keeps the screen clean), switch templates preserving every word, open **Past versions → Compare** to show single-section restore, then export PDF + Word and run **Check text & order** (pure browser PDF.js check, zero AI cost).
6. **Offline resilience (30 s):** Mention (or toggle `ENABLE_BEDROCK=false`) that editing, importing, OCR, version recovery, PDF/Word export, and readability checks all keep working without model calls.

---

## Verification & release readiness

### Tracked automated checks in this repository

- **Type & release hygiene:** `npm run check` (`tsc --noEmit`) and `npm run check:release` (paths, credential patterns, allowed `.env` keys, archive contents).
- At [`96591df`](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/runs/52756126219), `npm test` passed 58 tests including [authentication](../tests/auth.test.ts), [PostgreSQL](../tests/postgres.test.ts) and [Lambda handlers](../tests/lambda.test.ts). Playwright passed 22 [browser scenarios](../tests/workspace.spec.ts) against the production build and disposable PostgreSQL.
- **Opt-in live Bedrock check:** `node --env-file-if-exists=.env scripts/smoke-resume.mjs --live` (hard-capped at 8 calls; verifies rough-notes drafting, skills preview rewrite, and job-specific partial introduction against live Kimi K3.1).
- **Earlier checkpoint verification (commit `2c1479d`):**
  - TypeScript, release scan, and production Vite build passed (non-blocking `~538 kB` chunk warning).
  - Tracked and extended local unit suites, Playwright suite (`68/68` locally after updating **Filter layouts**), both offline UAT replay scripts (`23/23` and `22/22`), live Bedrock smoke test (`3/3` in 6 calls), and desktop Microsoft Word 16.0 spot-checks (4 single-page DOCX exports preserving all links) all passed.
  - Commit `9e94df4` followed with focused CSS/UI polish and skipped-quote word-boundary tests.

### Open items before a public hosted launch

- **Identity and recovery.** Complete [provider linking and recovery](AUTHENTICATION.md#staging-results) in staging.
- **Operations and backups.** Verify independent Neon backups, database restore, quota alerts and content-free latency monitoring. Repeat the staging rollback drill with active sessions. The SQLite backup command applies only to local data.
- **Licensing:** Choose and add a repository-wide open-source license if distributing broadly (bundled font licenses live under `public/` and `server/fonts/`).
- **CI test expansion:** Promote any additional desired regression scenarios into the tracked `tests/` suite so clean clones run them automatically in GitHub Actions.
- **Real-device checks:** Validate keyboard, screen-reader (NVDA/VoiceOver), and mobile touch-keyboard behavior on physical devices beyond browser emulation.
