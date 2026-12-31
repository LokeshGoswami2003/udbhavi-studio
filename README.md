# Udbhavi Studio

Describe your work to Kimi, watch your résumé update and export the PDF you see. On a computer, use **Chat** or **Edit** next to a live PDF. On a phone, **Preview** opens the same PDF. You can make a separate résumé for each job when attaching a posting.

[Showcase & engineering story](docs/SHOWCASE.md) · [Access and credentials](docs/ACCESS.md) · [Product and architecture plan](docs/PLAN.md) · [Serverless architecture](docs/AWS-ROLLOUT.md) · [Workflow runs](https://github.com/LokeshGoswami2003/udbhavi-studio/actions)

**[Project status and operations](docs/OPERATIONS.md) · 31 December 2026.** The [custom domain rollout](docs/DOMAINS.md) separates HTTPS setup, email verification and opening registration. The original private staging configuration offers restricted sign-in and [Kimi through Amazon Bedrock](docs/DELIVERY.md#private-staging-bedrock) with fictional résumé text. The planned public configuration uses email codes and keeps paid inference off. Both environments use AWS Lambda and separate Neon PostgreSQL databases.

Every push to `main` runs checks and deploys a passing build to staging. The owner can promote the same build in [Release Studio](https://github.com/LokeshGoswami2003/udbhavi-studio/actions/workflows/release.yml) after reviewing staging. See the [first production release](docs/DELIVERY.md#setup-status-on-30-december-2026), [launch plan](docs/ROLLOUT.md) and [release checklist](docs/RELEASE-CHECKLIST.md).

## Building with the coach

If Kimi is available, sign in and choose **Start from scratch → Start with chat**. On an existing résumé, ask “What would you improve first?” or use **+ → Review my résumé**. If you see **Make this line stronger**, the example underneath tells you which line Kimi will work on. **Add contact details** opens the form so you can enter an email, phone number or link on each line without sending a chat message.

Say “Just give me advice” for feedback, or describe a change in your own words. For example, “I left Cedar in April and joined Blue Orchard in June. I’m building a product search chatbot there.” Kimi can update both roles together. Correct any assumptions in your next message.

Ask “Is my summary too long?” for advice. Try “Could we try a shorter summary?” for a draft to compare. “Shorten my summary” saves the edit directly by default. To see all changes first, open **Chat settings** and turn on **Ask me before saving changes**. You can type “apply it” or “keep the original” when reviewing a draft.

Chat saves an ordinary edit as one version. **View change** shows the original and saved wording, highlighting just the words that changed. **Undo** restores the previous version and **Redo** reapplies the edit. You can also type “undo that” or “redo” in the same chat. These shortcuts work on the latest chat edit until you save another version. Use **Past versions** for older work.

Removing a job, project or summary, changing a pending proposal or rewriting existing content during a job addition requires review. Check names, titles and dates before sharing.

You can keep typing while Kimi works. A single line in the chat shows what is happening. The square **Stop response** button cancels a pending turn. Calls that have already started still count. Your next message stays in the composer until you send it.

Unsent messages and PDF selections stay with their chat while you switch between chats and the editor in this tab. Refreshing or signing out clears them. If a connection drops, Studio checks whether the reply was saved. **Retry last request** can recover a saved turn without a second model call. An unsaved turn may need another call.

Use **Chat tools (+) → My goal & tone** to save up to 300 characters about your goal, voice or style. Kimi can use it for writing and layout in this chat and when you choose **Continue in new chat**. A separate new chat starts without it. Remove it in the same menu or type “Start over” to clear both the note and attached posting.

**Chat tools → Ready to send?** asks for a final opinion on the visible résumé. It cannot apply edits. On the dashboard, **Review suggestion** opens the chat with a pending change. Press Ctrl/⌘ + K to search across résumé names and roles. Use the arrow keys to pick a result, Enter to open it and Escape to clear your search. On touch devices, Return inserts a new line and the arrow sends the message.

Choose **Chat tools → Add job description** to attach a posting of up to 12,000 characters to one chat. Select **Make a copy for this job** to start with a copy of your saved résumé. **See how I match** asks Kimi to compare the posting with the saved résumé. Expand **How your experience matches** to see exact phrases from the posting next to saved examples, related experience or gaps. These comparisons stay in the chat transcript even after detaching the job. Use **Check my match again** from Chat tools after editing. **Put my best points first** can move one existing line to the top of each relevant role or project. Review it before applying, then use Undo to reverse it. **Try a new summary** shows a draft for review. An attachment goes to Kimi with future chat requests until it is removed or the conversation is reset. After you change or remove the job description, you can still read the earlier messages. Kimi starts fresh.

Choose **Check text & order** in Chat tools or **Spacing & fit** to inspect the current PDF in your browser. Expand the extracted text to see reading order. The check uses PDF.js on the actual preview file without sending a model request. It compares key fields and can flag missing or altered text. It cannot simulate a specific employer’s screening software or predict a hiring result.

Open **All chats** to search messages, titles, your goal and tone, and attached postings, rename chats or delete one. Each résumé supports 30 chats. When a chat reaches its 100-message limit, **Continue in new chat** keeps the saved résumé, attached posting, goal and tone, and current draft. Previous messages stay in the original chat.

After an edit, Kimi can suggest one related improvement in chat. For example, adding a role can lead to a question about updating the summary. Reply in your own words to follow up. If space is tight, Kimi can suggest a specific cut and explain why.

Ask “Check my layout” for feedback, or “Improve the layout and keep all wording” for an edit. Kimi can inspect the rendered result, try a different page break or tune automatic spacing, then compare both versions before replying. You see one answer and one Undo. If a comparison fails, Studio keeps the checked edit without the optional refinement.

For documents of up to three pages, the server can send temporary masked page images to Bedrock for a résumé review, a layout request, a substantial edit or page placement. The name, contact row and dedicated link labels are masked. Other visible text can still identify you. Say “no images” for one request, open **Chat settings** and turn off **Let Kimi check how the page looks** for this browser, or set `KIMI_VISUAL_REVIEW=false` on the server. Images can increase cost and response time.

Studio allows 10 AI requests per account each UTC day. `AI_SHARED_DAILY_CALLS` caps the provider calls across accounts, including retries and optional reviews. The default is 50. Set a positive integer based on the daily budget and the expected number of active applicants times their typical calls per day. Check the `shared_ai_usage` log at 80% and 100% of capacity. The app shows each reset in the applicant’s local time. Manual edits, pending approvals and downloads remain available.

All accounts share the configured provider budget and have individual turn limits.

For a longer résumé, try “Balance the pages and keep my latest role on page one.” Studio measures whole entries in your template. Kimi can choose among valid breaks, and a section that continues on the next page repeats its heading. Chat identifies the first item on page two. Use **Continue to page 2** to check the result. **Undo** restores wording and pagination together.

Very long entries that cannot fit together use normal text flow. If a placement does not fit or a review fails, Studio keeps the last valid layout.

You can edit your résumé and download a backup without Kimi. Servers configured without Bedrock offer an offline coach with basic guided questions and formatting commands. Kimi never silently switches to that coach during a conversation.

**Recover a section** by opening **Past versions → Compare** alongside an earlier version. Use **What to restore** to pick a standard section such as Summary or Experience. Compare the two versions and restore just that section. Other sections and the current formatting stay intact. Restoring always creates a new version. Custom sections can be recovered through a full restore.

## Run locally

Use Node.js 24.11 or later in the 24.x line and npm. After installation, follow [database setup](docs/POSTGRES.md#run-locally) and [sign-in configuration](docs/AUTHENTICATION.md#configure-the-server) before starting Studio. Local test mail needs no AWS account.

~~~sh
npm ci
npm run dev
~~~

Open the URL printed by the server. The default is [127.0.0.1:3030](http://127.0.0.1:3030). For a production-style local build run `npm run build` then `npm start`. Stop the development server before switching. Windows PowerShell users can run `npm.cmd` if script execution is restricted.

1. Sign in, then start from scratch, import a résumé, browse templates, or choose Explore sample to try the fictional example. Compare the suggested summary, apply it, then open **Past versions** to restore the original.
2. Select the résumé name to switch, create or import. Open **Résumé actions** (•••) beside the name to rename or copy a résumé. A new chat shares the current résumé. A copy has its own history.
3. Try “Set title to Product Designer”, “Shorten my summary”, “Use Modern” or “Check layout”. Local mode is rule-based. Use Edit to make any change directly. Save edits before leaving.
4. Open the current template to compare 12 layouts. The template gallery previews the first page with your data and reports the full page count. The main viewer displays every page. Template switches reset template-specific styling. Spacing and content are retained.
5. Try “Use Campus”, “Put projects first”, “Use a serif font”, “Make headings teal” or “Fit to one page”. Check the result in the PDF. Select the page count below the preview to check **Spacing & fit**. Choose **Export** for PDF, Word or a backup.

## Desktop editing

- **View the PDF.** The viewer starts at Fit page and remembers your last zoom setting in this browser. Use Fit to width for reading, Ctrl + wheel to zoom, or the page arrows on longer documents. Drag the divider, use the arrow keys while it has focus, or double-click to reset it.
- **Work with Kimi.** Try “Tighten the second bullet under Northline.” Click a line to edit it yourself or choose **Improve** to see three writing styles. Pick one to request a preview from Kimi. Each style you try uses a chat request. For a smaller edit, highlight a phrase in the PDF and choose **Ask about selection**. You can ask a question or request a rewrite. Choose up to 1,600 characters from one field or bullet. If the same phrase appears twice, select a few more words. An older selection needs to be refreshed after a résumé change.
- **Review as you go.** When a change needs review, switch between **Original** and **Revised** in the PDF. Pale green highlights only appear in the viewer and may be approximate. You can ask for another change before saving. **Apply change** saves a version. **Discard** drops the suggestion. **Undo** restores the previous version. PDF export downloads what you see, with revised and unsaved files labeled separately. Word uses the same text as the preview. Backups always use the last saved résumé.
- **Edit directly.** Use **Edit** for names, contact details, experience and other changes you want to make yourself. To keep a suggested change, apply it before switching templates or saving a manual edit.
- **Save an editable copy.** Select **Export → Download a backup**. The JSON file includes the saved text, template and formatting. Chats and past versions stay in Studio. Choose **Import** and select the backup to create a new copy.
- **Edit the data directly.** Open **Résumé actions → Advanced → Edit résumé data (JSON)**. Invalid changes keep the last valid preview and block saving. Ctrl/⌘ + S saves valid changes in either editor.
- **Fit one page.** Studio tries measured spacing, inline details and smaller margins with a 10 pt minimum automatic body size (9 pt remains an explicit choice). Longer documents can still span pages. **Spacing & fit** reports page usage and estimated lines to trim. Kimi can propose content cuts when you ask it to fit one page.

## Choosing a template

| Audience | Starting points | Emphasis |
| --- | --- | --- |
| Students, freshers and interns | Campus, Launch | Education or projects first, with optional work history |
| Software and data roles | Blueprint, Modern | Compact technical skills or a chronological overview |
| Design and creative work | Studio, Portfolio | Project-led layouts with numbered or marked sections |
| Experienced professionals | Editorial, Classic, Executive | Career narrative and recent work |
| Finance, healthcare, research | Ledger, Care, Research | Credentials, specialist skills or education |

You can start with notes and let Kimi choose a layout. When importing, review the extracted fields and choose whether to include a redesign before sending anything to Kimi. Signing in returns you to the review. The 12 optional templates each have a fictional example. Selecting a template explicitly takes priority over the imported design.

On **Your résumés**, a small preview shows a saved page you opened in this tab, or a template sample when available. The dashboard remembers your sort order and job filter. Search by title or role, continue editing, or start a separate copy for a job. The copy opens with a fresh chat. In the editor, press **Ctrl+K** or **⌘K** to switch projects. Opening a résumé from the dashboard adds it to browser history so you can use Back to return.

For a saved résumé, choose **Design with Kimi** from the chat menu or desktop preview toolbar. Compare the proposed header, section order, job details, typography and spacing before applying the design. You can also adjust individual settings by hand.

Kimi receives the selected design’s section order and writing guidance. Studio controls the PDF and checks the proposed changes against your request. Ordinary wording edits keep your design. **Restore template defaults** resets presentation and section order while retaining your text, custom headings and links.

The layouts draw on [Jake Gutierrez’s personal résumé template](https://github.com/jakegut/resume) and the range of career stages illustrated in [MIT’s sample résumés](https://capd.mit.edu/resources/sample-resumes/). No template has a guaranteed screening score. See [Harvard’s bullet-point template](https://careerservices.fas.harvard.edu/resources/bullet-point-resume-template/) and [Michigan’s career center resources](https://careercenter.umich.edu/article/resume-resources) for additional examples of résumé structure.

The profile guide asks for missing details relevant to the draft. Each Save & continue records a version. Skip any question or close the guide. The Fill gaps button returns to incomplete fields. Review links detected in a PDF or DOCX and assign selected ones to the contact line, an entry or a certificate before creating the document. An entry can hold up to six references. A certificate link belongs to the exact line of text. Small corrections can retain a matching link. After larger changes, check **Certificate links** and reassign any unmatched reference before exporting.

## Data and limits

- Sign in before opening the workspace, including the sample. Sessions expire after seven days. Account controls include export, deletion, sign out and sign out everywhere. Export and deletion require a recent sign-in.
- PDF, DOCX and TXT import starts locally with text positions, paragraph structure, link targets and section heuristics. Review the fields, especially dates, bullets and links. Inputs are limited to 5 MB and PDFs to 12 pages. English image-only PDF pages use on-device text recognition. Complex columns, low-quality scans, arbitrary LaTeX and some writing systems can still require corrections. Studio embeds Japanese fallback fonts and flags characters outside its font coverage before export. JSON imports expect this app’s résumé schema.
- When you reopen a new Studio PDF, Studio recognizes renamed sections and restores the design. A template you explicitly select takes priority. The StudioDesign property contains only fixed formatting choices, section identifiers and heading positions. Studio ignores missing or invalid design data. Text recovery from a PDF can still be imperfect. Use **Download a backup** for an exact editable copy.
- The original file stays on the device. Local import starts with extracted text or file details. **PDF preview** sends the fields to the rendering server. It does not call Kimi. Choosing **Organize with Kimi** sends the extracted text, detected links and initial fields to the app server. Bedrock receives the text and links. Selecting **Save résumé** sends reviewed fields to the server. Render requests include the visible draft, including unsaved manual changes. Projects, versions, chats and account data are stored by the server. Keep local data and real résumés out of Git.
- Before public beta, complete provider linking and recovery checks, privacy and retention controls, cost monitoring and the remaining release checks. No repository-wide open-source license has been selected. Bundled fonts have their own notices in public/.

## Sections and layout

Use **Edit → Add custom section** to create up to six extra lists. Give each one a heading and add entries or move existing entries into it. In **Résumé formatting**, edit any heading and use the arrows to change section order. Chat understands “Rename Projects to Publications”, “Move experience 2 into a new Board Service section” and “Move Board Service before Education”. JSON retains the full structure. PDF and plain-text import use heuristics.

### Check a draft before saving

- **Original PDF** opens the uploaded pages locally. You can page through them and zoom without requesting a server preview. On pages with no usable text layer, Studio loads an English Tesseract worker and language data from this server. The scan stays in the browser. Check names, dates and figures carefully. Unreadable pages are flagged when other pages can still be imported.
- For a signed-in Kimi import, choose **Design only · keep my wording** to preserve reviewed fields. Studio receives the fields and sends Kimi the content and page measurements without the dedicated name, contact and link fields. Extracting text with Kimi instead may use a second attempt to recover omissions. **Compare** lets you inspect differences and restore individual entries, dates, subtitles or details. Check for renamed or merged entries before adding one back.
- When a PDF or Word file uses the same label for two links, such as a GitHub profile and a project repository, Studio uses their destinations and positions to keep them separate. Use **Check links** to review the addresses and assign any unmatched link before saving.
- **PDF preview** shows the rendered document next to the editable fields. Use **Your notes** or **File text** to check facts and **Edit details** to correct them. The formatting dialog also previews the PDF as you change its settings.
- **Spacing & fit** reports body size, summary lines, bullet count and the percentage of usable page height occupied. This percentage indicates how much space your text uses. Automatic sizing stays between 10 and 12 pt. You can select 9 pt manually.
- A short draft may prompt you for an outcome or a missing project detail. Add a bullet directly to the indicated entry. For a long bullet, edit that specific line or use **Shorten with Kimi** to save a shorter version with Undo. That request sends only the chosen bullet.
- Group skills on separate labeled lines, for example “Languages: Java, SQL” and “Cloud: AWS, Docker”. **Bold highlights** can emphasize results or skills or be switched off. **Reference links** switches project references between short labels and visible URLs. All templates start in black and white. Formatting offers the template’s suggested color when available. Choose A4 or US Letter under Paper size. Preview and export support up to 12 pages.

## Optional model

The backend uses Vercel AI SDK’s ToolLoopAgent with its Amazon Bedrock provider. The agent runs one generation step per reserved attempt. Studio validates edits and renders the proposed PDF before accepting it. It may use the second attempt to correct an invalid plan, retry throttling, improve layout or recover omitted evidence. Studio checks the new version against the first draft for lost entries, link targets and figures. Review the final facts with the source. No separate AI gateway or OpenAI key is needed.

If you have no local configuration yet, copy `.env.example` to `.env`. Set `ENABLE_BEDROCK=true` and provide permission through the AWS SDK credential chain. Keep AWS secrets out of the project. The default region is ap-south-1 and profile is in.moonshotai.kimi-k3.1. Verify access with the [AWS model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-moonshot-ai-kimi-k3-1-highspeed.html) and your AWS account.

Restart the app and sign in. Chat uses Kimi automatically on this server. For a first draft, choose **Start from rough notes**. Paste a work history or rough notes. Choose **Write my first draft** and check the details before saving. When importing, **Organize with Kimi** is optional. **Go back to my import** restores the earlier details. Requests can incur AWS charges. In chat, the server sends résumé sections excluding dedicated name, contact and entry-link fields, up to 16 recent chat messages (24,000 characters total), any saved coaching note and job description, page count and the current prompt. These fields can still contain identifying information. Drafting sends the notes as provided. The draft API accepts up to 24,000 characters and 40 supplemental links. The browser importer passes up to 40 supplemental links. Chat can use up to three model attempts, including retries and visual review. Drafting, extraction and the single-bullet tool each use up to two. Review all facts, dates, links and omissions. The server allows ten turns per account and fifty overall per UTC day (configurable via `AI_SHARED_DAILY_CALLS`). Throttling and unavailable-service responses return the personal allowance. The host limit counts all attempts, including those from deleted accounts. PostgreSQL also requires [per-attempt and daily cost settings](docs/POSTGRES.md#idle-behavior-and-limits) before enabling AI. Local editing and export remain available.

## Development

| Command | Coverage |
| --- | --- |
| `npm run check:release` | Check tracked and new non-ignored source files, common credential patterns and local configuration names |
| `npm run check` | TypeScript across client, server, shared schema and tests |
| `npm test` | Session isolation, stale revisions, quotas, AI response validation and PDF layout |
| `npm run build` | Production web bundle in dist/ |
| `npm run test:e2e` | Production build and disposable loopback PostgreSQL, Chrome on Windows or Chromium elsewhere |
| `node --env-file-if-exists=.env scripts/smoke-resume.mjs --live` | Opt-in paid Bedrock smoke check (fictional data, max 8 calls) |
| `node scripts/templates.mjs` | Regenerate the 12 gallery thumbnails with the production PDF renderer |
| `npm run samples` | Regenerate thumbnails plus PDF, editable JSON and layout measurements in `tmp/template-samples/` |
| `npm run format` | Prettier over source and tests |

Use a [dedicated test database](docs/POSTGRES.md#test-without-cloud-access) for PostgreSQL integration tests. Build before the browser tests. On Linux or macOS install Chromium with `npx playwright install chromium`. CI installs Linux browser dependencies and never needs access to AWS. Node may print an experimental SQLite warning.
