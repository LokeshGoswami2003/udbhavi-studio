# Udbhavi Studio · Product and engineering plan

For the public beta, follow the [launch plan](ROLLOUT.md) and [Lambda architecture](AWS-ROLLOUT.md). Port storage to PostgreSQL for Neon first, then implement hosted sign-in and the Lambda release path. The product milestones below describe the existing app and its evaluation goals.

**First release goal** — Help one person turn an existing résumé into a truthful, tailored PDF they would actually submit. Measure success by the time it takes to produce that PDF, the corrections needed after import, and whether the user can recover the original. For a summary of features, challenges solved, timeline and a demo script, see the [showcase & engineering story](SHOWCASE.md).

## The product

Start with a person who already has a résumé and a job in mind. They want to bring specific work forward, keep evidence intact and avoid spending an evening fixing layout. The most useful question to answer is “What changed, why, and does it still fit?”

An example session should take under ten minutes.

1. Import a résumé. Review the extracted text alongside editable fields. Correct any dates and confirm the source. Save a master copy.
2. Duplicate the master into a role-specific project. A project owns its document. Multiple chats can work on it. A separate project protects the master from changes.
3. Ask for a shorter introduction emphasizing a skill already evidenced in the résumé. Compare old and proposed wording. Accept it or discard it.
4. Review the rendered A4 sheet. Try a different layout without changing any content. If a line spills, try tighter spacing first. Make any content cuts explicit.
5. Export the exact PDF visible in the preview. Restore an older version and check that the corresponding text and links return.

**Working now** — Steps 1–5 for supported inputs, manual edits, local commands and bounded Bedrock suggestions. The sample conversation is a fictional, prewritten example with a real applicable edit. Blank projects start with an empty conversation. The server measures page count, page usage and split bullets in the same rendering pass that creates a PDF. It checks proposed changes again and returns a before/after count. The browser displays issues in the preview footer and the chat. A compact layout is a proposal, never a guarantee of one page.

**Next** — Check import accuracy and time to export for a real vacancy, then map each proposed claim to supporting text and list missing qualifications. The first release can stay free by keeping editing, rendering and export independent of an inference budget. Leave billing, shared editing, template sales and other document types out of the first beta.

## What changes from earlier Udbhavi work

The [first plan](https://github.com/LokeshGoswami2003/udbhavi/blob/main/docs/PLAN.md) and [later implementation checklist](https://github.com/LokeshGoswami2003/udbhavi-Mono/blob/main/docs/MVP_CHECKLIST.md) informed a fresh repository. The new workspace has no dependency on either deployment or its user database.

| Decision | Reason and consequence |
| --- | --- |
| One TypeScript application, separate client, server and shared modules | One Windows install and a common schema. Node serves the built site and API under the same origin. Extract services only when measured workload warrants it. |
| Keep the real PDF central | PDFKit draws structured data directly with embedded fonts. PDF.js displays those bytes. This removes a local TeX installation and a server compiler. Existing .tex projects and exact LaTeX typography require a later adapter. |
| New accounts and SQLite | A local user can try the product with no identity tenant, database server or cloud bill. Existing Auth0 identities and MongoDB documents do not migrate automatically. Revisit managed identity before opening signups to strangers. |
| Review edits before changing a document | A model response has no ability to write arbitrary paths, execute code or choose a user. A changed document invalidates pending suggestions. Restore creates a fresh revision. |
| Browser extraction | Raw PDF and DOCX files stay on the device. The optional AI step sends extracted text and detected addresses to Bedrock through the app server. Creating a project stores the reviewed fields. Text, edits and chat are still personal data on the app server. |

## Design and navigation

Offer import, guided setup, the template gallery and the fictional sample on a new guest’s first visit. Reopen the latest project on return. The document is the main visual. A short sample conversation teaches the interaction without a tutorial. Keep project switching and export in the header, conversation and direct editing on the left, and document presentation controls on the right.

| Surface | Primary action | Recovery |
| --- | --- | --- |
| Project menu | New blank project, import, duplicate, rename, switch, JSON backup | Confirm deletion. Deleting a project removes its history. |
| Chat | Ask for coordinated edits or quote a selection in the PDF. Compare the original inline and toggle versions in the PDF. | Discard, open earlier chats, switch to local editing on provider error. |
| Edit | Modify fields and add or remove entries with a live preview | Save a version explicitly or cancel. Warn before navigation with an unsaved edit. |
| Source | Edit validated résumé JSON, with live preview and Ctrl + S | Keep the last valid PDF when there is a syntax or schema error. |
| Preview | Template, spacing, page navigation, zoom, full view, export | Show page count and rendering errors. Disable export while a new PDF is pending. |
| History | See the version, reason and timestamp | Restore without erasing more recent work. Add a full side-by-side comparison next. |
| Account | Convert a guest workspace, sign in, view name and email, sign out | Add verified email, recovery, account export and deletion before public signup. |

**Design system.** Use Inter for controls and body copy, Source Serif 4 for the wordmark, dialog titles and Editorial names. The eight-petal mark identifies the assistant. Evergreen #165944 is for primary actions and selection. Ink #1E2725 on white carries reading text. Pale green marks proposed wording, warm rose marks the original, with explicit text actions for clarity. The preview sits on #E2E6E5 with a quiet paper shadow. Keep icon controls compact, align content to a 4 px rhythm and reserve round pills for suggested commands. The resizable left pane starts at 39% of desktop width. The full A4 page fits within the remaining height and width. Below 760 px, Chat, Edit and Preview share one screen. Design improvements to verify include larger touch targets, keyboard navigation, screen-reader order for selectable PDF text and contrast checks at 200% browser zoom.

## Engineering layout

The diagram and request paths describe the current local implementation. See the [hosted request flow](AWS-ROLLOUT.md#target-architecture) for changes to guest creation, storage and PDF rendering.

~~~mermaid
flowchart LR
  F[Local PDF / DOCX / TXT / JSON] --> R[Review in browser]
  R --> U[React workspace]
  U -->|HTTPS and session cookie| A[Express API]
  A -->|owner and version checks| D[(SQLite)]
  A --> P[PDFKit and embedded fonts]
  P --> B[PDF bytes]
  B --> V[PDF.js canvas and selectable text]
  B --> E[Download]
  A --> L[Local commands]
  A -->|opt-in and quota| K[Bedrock Converse]
  K --> G[Validate ordered edits and render candidate]
  L --> G
  G --> U
~~~

**Document model.** The résumé stores name, professional title, contact, summary, experience, projects, education, skills, awards and credentials, career stage, template, spacing, accent color, typeface and preferred first section. Entries can have a title, subtitle, dates, bullet lines and a reference link. The schema in [shared/resume.ts](../shared/resume.ts) validates imports and writes. IDs belong to accounts, projects and threads. The initial version number is 1. Chats hold proposals with the base version and original field. Applying a change runs on the server using the stored proposal. A stale write returns HTTP 409. SQLite commits the current project and immutable snapshot together.

| Storage | Current contents | Scaling step |
| --- | --- | --- |
| users, sessions | Optional email and password hash, random session token digest, expiry | Map verified identity issuer and subject to stable user IDs. Require proof before linking accounts. |
| projects | Owner, title, résumé and threads in a JSON record, updated time | Move hosted projects to PostgreSQL JSONB with a separate row revision before scaling out. Split messages later if needed. |
| versions | Project, version, timestamp, reason and full résumé snapshot | Add parent lineage, renderer revision and template version for faithful historical reproduction. |
| usage | Count per user per UTC day | Record units and actual cost, enforce a monthly spend ceiling, alert on anomalies. Keep content out of telemetry. |

**Request boundaries.** GET /api/session starts a guest workspace or returns an existing account. POST /api/account/signup, login and logout control sessions. POST /api/draft returns structured fields for optional AI drafting or extraction without creating a project. POST /api/projects creates a new document. GET, POST and DELETE /api/projects/:id read, mutate and remove owned projects. The action union covers save, rename, thread, chat, reply and restore. GET /api/projects/:id/history lists versions. POST /api/preview accepts a validated draft and returns an uncached PDF. GET /health checks the process and database.

**Local operation.** Run a single app instance on loopback. Use one writable data directory outside the release bundle. Vite runs as development middleware only. The legacy single-host pilot uses a TLS proxy. The proposed hosted API uses API Gateway. Logs should contain request IDs, error classes, timings and token counts only. The [legacy runbook](DEPLOYMENT.md) describes the single-host workflow.

## Assistant policy and provider choices

[Access, provider isolation and a draft ChatGPT interest statement](ACCESS.md)

1. Deterministic commands handle formatting, template selection and explicit field replacements. Rendered page count is authoritative for the current viewer. The renderer measures sparse last pages and split bullets. Add line-level diagnostics for stranded headings and exact glyph coverage.
2. The optional hosted adapter uses [Bedrock Converse with Kimi K3.1](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-moonshot-ai-kimi-k3-1-highspeed.html) through the India profile in Mumbai. Its geography includes Mumbai and Hyderabad. Omit the dedicated name, contact and entry URL fields from chat context. Drafting and AI extraction send the supplied source text and links, including any contact details. Other entries and recent messages may contain personal details. Show this before selection. Do not send raw files.
3. The model returns a bounded sequence of set, add, move and remove operations. [The interpreter](../server/agent.ts) accepts only known fields and list indices. The server validates the whole result and checks figures, URLs and explicit removal requests. These checks cannot prove that a claim is true. The current proposal is the basis for follow-ups until accepted or discarded. The renderer measures all affected pages using embedded font metrics. A failed validation or unresolved page-fit request can trigger one additional model call with feedback. Each call consumes quota. User edits and suggestions remain reviewable before saving.

   The renderer first tries inline metadata and tighter spacing. It can shrink margins to 24 pt and body text to 9 pt. If a longer résumé needs multiple pages, it can restore more generous spacing and move intact entries to balance the last page. Formatting alone never deletes text. The model can separately propose edits to reduce length.

4. Keep account login and inference entitlement separate. [Website sign-in](https://developers.openai.com/siwc/website) is a limited partner integration. [ChatGPT plan usage](https://developers.openai.com/siwc/quickstart) needs separate authorization for eligible Responses API requests. For a hosted release, obtain access before offering it. For an eligible [local or open-source client](https://developers.openai.com/siwc/token-sharing-open-source), prototype browser authorization, per-host identity, validated OAuth scopes, local credential storage and revocation. A public GitHub repo alone does not establish eligibility. ChatGPT plans cannot fund AWS inference.
5. If first-party OpenAI API support is needed, add a server-funded Responses adapter returning the same validated proposal contract. Keep per-provider budgets and user consent independent.

## Delivery sequence and evidence

| Stage | Deliverable | Exit check |
| --- | --- | --- |
| 0 · Local baseline | Current workspace, local accounts, projects, chats, templates, import, export, optional Kimi and CI | Fresh checkout builds. A fictional PDF exports, reimports and restores. Two sessions cannot read each other’s drafts. |
| 1 · Private evaluation | Three private PDFs passed a local import and export check. Next, verify every date, link and title, then produce one variant for a real vacancy | Inspect the actual PDF on phone and desktop. Copy text into a plain editor and verify reading order. Record minutes and manual corrections without storing content in the repo. |
| 2 · Import reliability | Extend the existing DOCX and PDF column tests to scanned files and custom headings. Record source spans and unresolved fields. Explore importing a limited .tex subset as text. | Flag scans and ambiguous dates. On a 20-file authorized set, report per-field accuracy and missed links. Every omission is visible at review. Never execute user LaTeX. |
| 3 · Role tailoring | Duplicate the baseline, match job requirements to evidence and explain which facts support each proposed change | Test 30 representative requests including prompt injection, absent skills and invented metrics. Unsupported claims must be flagged or turned into questions. |
| 4 · Layout assistant | Automatic fitting, selectable text and approximate change highlights are in place. Verify reading order, font coverage and highlight accuracy on complex documents. | No text clipping in the fixture set. Preserve dates, links and experience under every template. Report any two-page result honestly. |
| 5 · Temporary staging | Managed identity or verified email, account recovery and deletion, privacy notice, quotas by spend, monitoring, encrypted backup and tested restore | Prove deletion, rollback, restore and tenant isolation. Verify all paths with Bedrock disabled. Rehearse concurrent functions, database wake-up, interrupted writes and quota exhaustion, then remove temporary resources. |
| 6 · Public beta | Allow self-service access after the release checks. Observe five consenting users and review costs, usability and uptime | Proposed target is four of five users exporting a reviewed PDF in ten minutes, zero invented claims accepted, no missing experience and no unrecoverable edits. Report the measured results. |

### Questions for the first five sessions

- Which fields needed correction after import? Could the user tell what had been missed?
- Did the user understand when a suggestion would change the résumé?
- Could they create a job-specific copy without changing the master?
- Which manual layout corrections remained after the assistant checked the page?
- Would they send the exported PDF to an employer? What is the first thing they would still change?

Treat these targets as experiments. Track completion, time to export, correction count, restore success, inference cost per exported résumé and the most common formatting failure. Avoid collecting résumé text or job descriptions in product analytics.
