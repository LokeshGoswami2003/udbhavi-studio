# Sign-in and account recovery

[Launch plan](ROLLOUT.md) · Members only · Better Auth on Express and PostgreSQL

**Hosted status.** Both [private environments](DELIVERY.md#first-production-promotion) block public sign-in. Private staging offers Google, GitHub and LinkedIn to the operator. Production has no social providers. Staging supports a [single verified inbox](#private-staging-email-codes). Production email codes are off. See [staging results](#staging-results) and [browser access](#renew-private-browser-access).

## Sign-in experience

Opening Studio displays one screen for registration and returning users. A visitor can request a code or choose a configured social provider. Only after verification can a member open the sample, import a file, preview, edit, use AI or download work. The initial cookie-free session check returns available methods without creating any database rows. There is no guest workspace, password form or transfer step.

The first verified sign-in creates a Studio owner and a sample in one transaction. A unique Better Auth user ID binds that owner across sessions. Project access never depends on a supplied email, résumé name or browser-selected owner. The [members migration](../server/004-members.sql) invalidates old sessions, removes password credentials and disables pre-auth owners while preserving their projects. Keep legacy metadata restricted to the database owner. An existing workspace needs an independently verified migration before access can resume.

## Configure the server

1. Follow [PostgreSQL setup](POSTGRES.md#run-locally), including the grants after migration. Set a stable random `BETTER_AUTH_SECRET` shared by all workers. Generate it with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Store the value privately.
2. For loopback tests use an isolated development database, `STUDIO_LOCAL_MAIL=true` and fictional addresses ending in `@example.org`. Find the latest code in `~/.udbhavi-dev/latest-email.txt` on the server. It expires in five minutes. Never expose the development process through a tunnel. Hosted mode rejects the local sender.
3. For staging and production, disable local mail and set a canonical HTTPS `PUBLIC_ORIGIN`. To enable real email in a future release, configure `SES_FROM`, `SES_REGION` and a role permitted to send from that identity. Set `AUTH_DAILY_EMAILS` for the shared UTC budget. It defaults to 100 attempts. Configure each social method with matching `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or the corresponding `GITHUB_` and `LINKEDIN_` pairs. Missing methods stay hidden. The API requires at least one method.
4. Use the registered callbacks below. Desktop and mobile use full-page provider redirects. The local callback origin is `http://127.0.0.1` with the configured port. The server fixes the return destination. It never accepts a redirect target from the UI.

## Provider decision

[Self-hosted Better Auth](https://better-auth.com/docs/integrations/express) shares the API's PostgreSQL pool. We maintain updates and abuse protection. It supports our choice of providers and explicit control over [identity linking](https://better-auth.com/docs/concepts/users-accounts). Automatic linking requires a verified Studio email and the same verified address from a newly used provider. Comparison ignores case and preserves dots and plus tags. No provider can bypass verification. Once connected, the provider’s stable account ID determines the workspace even if the provider changes its email. Existing identities never move between workspaces.

## Connect another sign-in method

- **From sign-in**, choose Google, GitHub or LinkedIn and approve access. A new provider with the same verified email opens the existing workspace automatically. A different verified address can start a separate workspace. A provider that cannot confirm the address cannot join an existing workspace.
- **From Account → Sign-in methods**, choose **Connect** within five minutes of signing in, including after signing in by email code. Approve the provider prompt with the same verified email. Studio returns to Account and lists connected providers. Sign out and back in first if the session is older.
- **By email**, request and enter a six-digit code for the account address. This works for social and email-first accounts whenever delivery is available. The code verifies mailbox access on each use. Email codes require no separate provider record or password. Local delivery only supports fictional addresses ending in `@example.org`.

This policy relies on continued ownership of the email address. Reassigned mailboxes and stale verification claims can grant unintended access. Use a personal address you control. Recovery after losing all methods and self-service disconnection remain future work.

The authenticated, rate-limited `POST /api/account/link` accepts a configured provider and sets fixed return URLs. Better Auth binds the link to the initiating session and checks that it is still active on return. A different or unverified email, a revoked session or an identity owned by a different member cannot complete the link. The new provider uses the existing Better Auth user and Studio owner. The application clears provider token fields on account creation and updates. No project copies or schema migration are needed.

## Registration checklist

Keep fixed callback hostnames and reserve separate production credentials. Use the exact staging stack `Origin` plus the path below. Keep existing local callbacks intact. No wildcard domains, arbitrary PR callbacks or client-supplied return URLs. Publish working home, privacy, terms, support and deletion pages and complete each provider's branding, domain and review requirements before launch.

- [Google policy](https://developers.google.com/identity/protocols/oauth2/policies) requires a separate project per deployment tier. Create a [web client](https://console.cloud.google.com/auth/clients) in the staging project.
- For a shared nonproduction [GitHub OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app), add a callback in [Developer settings](https://github.com/settings/developers). For [LinkedIn](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow), add a redirect URL in the existing [app’s Auth tab](https://www.linkedin.com/developers/apps). Sharing a registration couples credential rotation and revocation across local and staging. Use separate clients if the environments need independent rotation.

| Method | Configuration and minimal data | Verify before enabling |
| --- | --- | --- |
| [Google](https://better-auth.com/docs/authentication/google) | Web OAuth, `/api/auth/callback/google`, `openid email profile`. Use the OIDC issuer and subject. | Test a personal Google account and a Workspace account. Verify audience, external publishing status and redirect URI. No Drive or Gmail access. |
| [GitHub](https://better-auth.com/docs/authentication/github) | OAuth App, `/api/auth/callback/github`, basic profile and `user:email`. Key on the immutable numeric ID. | Use verified primary email when available. Test private email and denial. No repository, workflow or organization scopes. [OAuth flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) |
| [LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2) | Request **Sign In with LinkedIn using OpenID Connect** in Products. Use `/api/auth/callback/linkedin` and `openid profile email`. | Complete app and organization checks where required. Confirm the [adapter](https://better-auth.com/docs/authentication/linkedin) receives a stable subject. Email and its verification claim can be absent. No profile import or posting. |
| [Email OTP](https://better-auth.com/docs/plugins/email-otp) | SES transactional subdomain in the chosen region. Verify sender, DKIM, aligned SPF or DKIM and [DMARC](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html). Use IAM to send through SES. | Request [production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) in that region. Test delivery, bounces, complaints, suppression and delayed codes. Configure a monitored reply/support inbox. |

## Staging results

On 30 December 2026 the operator reported that Google, GitHub and LinkedIn sign-in worked on [private staging](OPERATIONS.md#where-the-project-stands). Google uses a separate staging project. GitHub and LinkedIn reuse their local nonproduction registrations with additional staging callbacks. Coordinate rotation of those shared credentials. Keep production registrations separate.

| Check | Result |
| --- | --- |
| Live API and edge | All three methods appeared. Each authorization URL had the expected provider host, client ID, exact callback and state. Simulated cancellation returned to Studio without issuing a session. |
| Private access | An ordinary request, a probe on sign-in, mixed probe and browser credentials, and an email-code request were rejected. The authorized browser reached the site. |
| Account linking | A read-only count found Google and GitHub linked to one member and one workspace. No saved LinkedIn link appeared in that snapshot. Verify LinkedIn separately by signing out and returning to the same workspace. |
| Token retention | The observed social account rows contained no provider access, refresh or ID tokens. This check covers the observed rows only. |

The operator's confirmation covers the browser test. Automated redirect checks stop before provider consent. Repeat sign-in, revocation and recovery for each provider before public release. Keep identity details and callback parameters out of documentation.

## Renew private browser access

1. Check the [staging stack deadlines](OPERATIONS.md#read-only-deployment-checks). If a valid credential already exists on this machine, skip to step 3. A Studio login and a private access cookie have different lifetimes.
2. For a new window, run `node infra/delivery/staging-browser.mjs prepare` from the repository. This replaces the local token. Apply the new `BrowserDigest` and `BrowserExpires` to **udbhavi-staging** through a reviewed CloudFormation update. Keep the existing template, social version, remaining parameters and live aliases. Verify the only effective change is gate code. Preparing a local token alone does not grant access.
3. With AWS read access and Chrome installed, run `node infra/delivery/staging-browser.mjs open`. The launcher checks the token against the deployed digest and opens an isolated window. The host-only, Secure, HttpOnly, SameSite=Lax cookie expires after at most one hour and cannot exceed either gate deadline. The operator window lasts two hours from preparation. Reopen within that period if needed.
4. Sign in directly with a provider. Use **Account → Sign-in methods** within five minutes to connect another verified identity. Sign out and back in with each method. Confirm the same fictional project is visible. Sign out everywhere and check an existing session from another browser.
5. Close the window after testing, remove any manually installed staging cookie and clear any copied token. Remove the local credential when done. To invalidate all copies early, rotate the gate digest or disable browser access. Deleting a local file cannot revoke an issued cookie.

## Private staging rehearsal

Use this procedure for initial setup or a provider change. For another test window with the same providers, use [browser renewal](#renew-private-browser-access).

The [optional staging template](../infra/delivery/social.mjs) changes only the staging API settings and private gate. The standard template keeps sign-in blocked. No SQL change is required. The probe header continues to deny sign-in. The operator gets a separate expiring browser cookie, which CloudFront removes before forwarding. Email and Bedrock require separate flags. Preserve all active flags on subsequent updates.

1. Confirm callbacks and consent for the test identities. Store only the selected provider pairs, such as `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, in the staging Secrets Manager JSON record `udbhavi-staging/social`. Keep its version ID for `SocialVersion`. Use the [versioned secret references](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/dynamic-references-secretsmanager.html) in the template. Rotate by updating this parameter with the new version ID.
2. Run `node infra/delivery/social.mjs staging.json` for all three providers, or append names such as `github linkedin` to stage a subset. Run `node infra/delivery/staging-browser.mjs prepare` on the operator machine. This writes a random credential to the private user directory and prints only its digest and two-hour deadline. Each preparation replaces the local credential.
3. Review an update change set for `udbhavi-staging` using `BrowserDigest`, `BrowserExpires`, `SocialVersion` and previous values for all existing parameters. Check drift first. Stop on any unexpected change, replacement, alias reset or IAM change. Keep the original stack expiry. Apply the reviewed update and run [Release Studio](DELIVERY.md#release-from-github) on main for staging only. The new API configuration takes effect when the workflow publishes a version and moves the live alias.
4. Confirm an ordinary browser still gets 403. Run `node infra/delivery/staging-browser.mjs open` with Chrome installed and permission to describe the staging stack. The isolated window uses a host-only cookie valid for up to one hour. Sign in manually. Test cancellation, successful return, account linking, logout and revocation for each enabled provider. Use fictional résumé details. Keep callback queries, session cookies and personal details out of logs.
5. Close the window and remove the local `~/.udbhavi-dev/staging-browser` credential. Browser expiry blocks further visits but leaves the API configuration in place. To disable the rehearsal, restore the [standard target](DELIVERY.md#bootstrap-a-private-target-separately) through a reviewed staging update, promote the resulting configuration and verify sign-in denial. Keep production unchanged.

## Private staging email codes

**Verified on private staging.** One real code reached the verified inbox in Spam, opened the existing Google-linked account and failed on replay. Signing out revoked the test session. Local development can still use the file inbox. The optional email configuration uses Amazon SES in the stack region. It needs no new domain or database migration.

1. **Identity verified on 30 December 2026.** SES reported `SUCCESS` and `VerifiedForSendingStatus=true` for the Google-linked staging inbox in the stack region. For a replacement inbox, [verify the address](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html) and follow the link in that inbox. The [SES sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) restricts recipients to verified identities or the simulator. This test uses one mailbox as sender and recipient.
2. Preserve all provider pairs in `udbhavi-staging/social`. Add `SES_FROM` with the exact verified lowercase address, save a new secret version and keep the previous version available for rollback. The template sets `STUDIO_OTP_RECIPIENT` to that same address. Keep the address out of source and release logs. It will be visible to operators with access to the resolved API settings and IAM policy.
3. Deploy the reviewed application code to private staging first. Generate the optional template with `node infra/delivery/social.mjs staging.json --email`. Review the change set against the current social template. Supply the new `SocialVersion` and keep other parameters, including the existing deadlines. [Renew browser access](#renew-private-browser-access) separately if expired. Expect API settings, the private gate and one staging-only policy for the API role. Stop on any other effective change or replacement.
4. Verify the [SES permission](https://docs.aws.amazon.com/ses/latest/dg/control-user-access.html) allows only `ses:SendEmail` from the selected identity to that inbox. The gate permits only POST for the two email routes with valid private browser access. The deployment probe still gets 403. Run [Release Studio](DELIVERY.md#release-from-github) on main with production review off to publish the configuration. Check the live alias, anonymous methods and social sign-in again.
5. Request a code with **Continue with email**. Test a refused address, delivery, resend, the previous code, an incorrect code, expiry, replay and logout. Confirm the same email reopens the original workspace. Check for delayed or missing mail separately. A successful SES request only establishes acceptance for sending.
6. To turn email off, restore the social-only template without `--email`, select the previous social version and publish a staging-only release. Verify email routes are blocked and the API role has lost its mail permission. A code rollback alone cannot remove that permission.

The app limits requests to one per address per minute and this template caps attempts at ten per UTC day across workers. Failed sends count against both limits. Studio discards the failed code and returns a retry message without provider diagnostics. A production launch needs an independently approved sender, delivery monitoring and a separate access decision.

## Server controls and checks

[Auth routes](../server/auth.ts) expose only code sending, verification, social sign-in and exact provider callbacks. The application checks request origin, limits payloads and applies shared database throttles. Codes are protected with a keyed digest, expire after five minutes, rotate on resend and allow three guesses. The resend interval is one minute. The browser receives a cookie and no token in JSON.

A member session lasts up to seven days. Cookie caching and automatic refresh are off. Hosted cookies are host-only, Secure, HttpOnly and SameSite=Lax. Writes recheck the session under lock. Sign out revokes the current session. Sign out everywhere revokes every session. Export and account deletion require sign-in within the last five minutes. Deletion cascades to identities, sessions, projects and versions.

Run `npm test` and `npm run test:e2e` with a disposable loopback PostgreSQL server. [Auth tests](../tests/auth.test.ts) cover rejected access, OTP reuse, expiry, two devices, secure cookies, session revocation and cancelled social redirects. Before release test real callbacks, provider failures, verified and private emails, collision handling, SES delivery, account recovery and revocation on separate workers. Inspect token storage, redacted logs and the reverse proxy's client IP handling. Review the privacy and eligibility flow before real registration.

## Approval tracker

Local verification completed on 30 December 2026. Google, GitHub and LinkedIn each returned to Studio using real provider credentials. All three identities were linked to one member and one workspace. The database check found no stored provider access, refresh or ID tokens. Email codes used fictional addresses and local delivery.

Record progress separately for staging and production. The entries below refer to hosted registrations. The December Mumbai SES sandbox check does not establish readiness in another region. Verify the chosen sending region separately. Store the actual registration IDs and evidence in the private release record.

| Dependency | Owner | Staging status | Required evidence |
| --- | --- | --- | --- |
| Domain, DNS and support inbox | Operator | Unverified | HTTPS origin, domain control, monitored mailbox and policy URLs |
| Google OAuth | Identity owner | Separate project, stored link verified | Public audience, production callback and publishing checks |
| GitHub OAuth | Identity owner | Shared nonproduction app, stored link verified | Dedicated production app, exact callback and private-email test |
| LinkedIn OIDC | Identity owner | Redirect and cancellation passed, stored link unconfirmed | Verify return to the same workspace, missing email and production scopes |
| SES | Operator | Sandbox, one-inbox delivery and replay rejection verified. | Resolve spam placement. Review domain authentication, regional production access and bounce handling before launch. |
