# Udbhavi Studio

Chat about a résumé, review a proposed edit, and export the PDF you see. An early full-stack workspace for a personal résumé and role-specific versions.

![Desktop editor showing a fictional résumé and a reviewable summary edit](docs/studio.png)

[Start screen](docs/welcome.png) · [Template browser](docs/templates.png) · [Access and credentials](docs/ACCESS.md) · [Product and architecture plan](docs/PLAN.md) · [Deployment runbook](docs/DEPLOYMENT.md) · [Mobile editor](docs/phone.png) · [Workflow runs](https://github.com/LokeshGoswami2003/udbhavi-studio/actions)

## Run locally

Use Node.js 24.11 or later in the 24.x line and npm. No AWS account is required for local editing.

~~~sh
npm ci
npm run dev
~~~

Open [127.0.0.1:3030](http://127.0.0.1:3030). For a production-style local build run `npm run build` then `npm start`. Stop the development server before switching. Windows PowerShell users can run `npm.cmd` if script execution is restricted.

1. Start from scratch, import a résumé, browse templates, or choose Explore sample to try the fictional example. Compare the suggested summary, apply it, then open version history to restore the original.
2. Use the project name at the top to create a blank résumé, import one or duplicate a master for a specific role. A new chat shares the current project. A duplicate has independent history.
3. Try “Set title to Product Designer”, “Shorten my summary”, “Use Modern” or “Check layout”. Local mode is rule-based. Use Edit to make any change directly. Save edits before leaving.
4. Open the current template to compare 12 layouts. The desktop viewer renders the first page with your own data and measures the entire PDF. Template switches reset template-specific styling. Spacing and content are retained.
5. Try “Use Campus”, “Put projects first”, “Use a serif font”, “Make headings teal” or “Fit to one page”. Review the measured change before applying. Click the page count in the preview footer for layout checks. Export a PDF or download the structured JSON from the project menu.

## Choosing a template

![Browse templates and inspect a preview before applying](docs/templates.png)

| Audience | Starting points | Emphasis |
| --- | --- | --- |
| Students, freshers and interns | Campus, Launch | Education or projects first, with optional work history |
| Software and data roles | Blueprint, Modern | Compact technical skills or a chronological overview |
| Design and creative work | Studio, Portfolio | Project-led layouts with numbered or marked sections |
| Experienced professionals | Editorial, Classic, Executive | Career narrative and recent work |
| Finance, healthcare, research | Ledger, Care, Research | Credentials, specialist skills or education |

The gallery uses a common fictional sample so you can compare typography and structure. Recommendations use your target role and experience stage. You can override them. No template has a guaranteed screening score. See [Harvard’s bullet-point template](https://careerservices.fas.harvard.edu/resources/bullet-point-resume-template/) and [Michigan’s career center resources](https://careercenter.umich.edu/article/resume-resources) for additional examples of résumé structure.

The profile guide asks for missing details relevant to the draft. Each Save & continue records a version. Skip any question or close the guide. The Fill gaps button returns to incomplete fields. Review links detected in a PDF or DOCX and assign selected ones to the contact line or a project before creating the document.

## Data and limits

- SQLite lives in the ignored .data directory. A guest session lasts seven days. Signing up retains guest projects. Signing into a different account leaves guest projects behind. Expired guest records are cleaned on startup or new guest creation. Account data stays on this server.
- PDF, DOCX and TXT import uses browser extraction and heading heuristics. Review the fields, especially dates, bullets and links. Inputs are limited to 5 MB and PDFs to ten pages. Scans, complex columns, arbitrary LaTeX and non-Latin fonts need more work. JSON imports expect this app’s résumé schema.
- The original upload remains in your browser. Selecting Create project sends reviewed fields to the server. Render requests include the visible draft, including unsaved manual changes. Projects, versions, chats and account data are stored by the server. Keep local data and real résumés out of Git.
- This is an early local build. Before a public hosted pilot, complete recovery, identity verification, privacy and retention controls, cost monitoring, and the release checks in the plan. No repository-wide open-source license has been selected. Bundled fonts have their own notices in public/.

## Optional model

Copy .env.example to .env, set ENABLE_BEDROCK=true and provide permission through the AWS SDK credential chain. Keep AWS secrets out of the project. The default region is ap-south-1 and profile is in.moonshotai.kimi-k3.1. Verify access with the [AWS model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-moonshot-ai-kimi-k3-1-highspeed.html) and your AWS account.

Restart the app, sign up or sign in via the account icon, then choose Kimi in the composer. Requests can incur AWS charges. The server sends résumé sections excluding dedicated name, contact and entry-link fields, up to six recent chat messages, page count and the current prompt. These fields can still contain identifying information. The server allows ten attempts per account and fifty overall per UTC day. These request limits do not impose a currency cap. Local editing and export remain available.

## Development

| Command | Coverage |
| --- | --- |
| `npm run check:release` | Check tracked paths, common credential patterns and local configuration names |
| `npm run check` | TypeScript across client, server, shared schema and tests |
| `npm test` | Session isolation, stale revisions, quotas, AI response validation and PDF layout |
| `npm run build` | Production web bundle in dist/ |
| `npm run test:e2e` | Production build in Chrome on Windows or Chromium elsewhere, disposable in-memory database |
| `npm run format` | Prettier over source and tests |

Build before the browser tests. On Linux or macOS install Chromium with `npx playwright install chromium`. CI installs Linux browser dependencies and never needs access to AWS. Node may print an experimental SQLite warning.
