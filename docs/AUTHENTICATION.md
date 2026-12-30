# Sign-in and account recovery

[Launch plan](ROLLOUT.md) · Members only · Better Auth on Express and PostgreSQL

**Hosted status.** Both [private environments](DELIVERY.md#first-production-promotion) block public sign-in and use synthetic sessions for verification. The steps below describe local sign-in and the intended member experience once hosted providers are configured.

## Sign-in experience

Opening Studio displays one screen for registration and returning users. A visitor can request a code or choose a configured social provider. Only after verification can a member open the sample, import a file, preview, edit, use AI or download work. The initial cookie-free session check returns available methods without creating any database rows. There is no guest workspace, password form or transfer step.

The first verified sign-in creates a Studio owner and a sample in one transaction. A unique Better Auth user ID binds that owner across sessions. Project access never depends on a supplied email, résumé name or browser-selected owner. The [members migration](../server/004-members.sql) invalidates old sessions, removes password credentials and disables pre-auth owners while preserving their projects. Keep legacy metadata restricted to the database owner. An existing workspace needs an independently verified migration before access can resume.

## Configure the server

1. Follow [PostgreSQL setup](POSTGRES.md#run-locally), including the grants after migration. Set a stable random `BETTER_AUTH_SECRET` shared by all workers. Generate it with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Store the value privately.
2. For loopback tests use an isolated development database, `STUDIO_LOCAL_MAIL=true` and fictional addresses ending in `@example.org`. Find the latest code in `~/.udbhavi-dev/latest-email.txt` on the server. It expires in five minutes. Never expose the development process through a tunnel. Hosted mode rejects the local sender.
3. For staging and production, disable local mail, set a canonical HTTPS `PUBLIC_ORIGIN`, and configure `SES_FROM`, `SES_REGION` and a role permitted to send from that identity. Set `AUTH_DAILY_EMAILS` for the shared UTC budget. It defaults to 100 attempts. Configure each social method with matching `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or the corresponding `GITHUB_` and `LINKEDIN_` pairs. Missing methods stay hidden. The API requires at least one method.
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

Keep fixed callback hostnames and separate credentials even while staging compute is offline. Keep staging restricted to authorized testers. Reserve distinct HTTPS origins, for example `https://staging.example.com` and `https://studio.example.com`. Create separate clients and secrets for each environment. Use the exact origin plus the path below. No wildcard domains, arbitrary PR callbacks or client-supplied return URLs. Use local clients or mock providers in development. Publish working home, privacy, terms, support and deletion pages and complete each provider's branding, domain and review requirements.

| Method | Configuration and minimal data | Verify before enabling |
| --- | --- | --- |
| [Google](https://better-auth.com/docs/authentication/google) | Web OAuth, `/api/auth/callback/google`, `openid email profile`. Use the OIDC issuer and subject. | Test a personal Google account and a Workspace account. Verify audience, external publishing status and redirect URI. No Drive or Gmail access. |
| [GitHub](https://better-auth.com/docs/authentication/github) | OAuth App, `/api/auth/callback/github`, basic profile and `user:email`. Key on the immutable numeric ID. | Use verified primary email when available. Test private email and denial. No repository, workflow or organization scopes. [OAuth flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) |
| [LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2) | Request **Sign In with LinkedIn using OpenID Connect** in Products. Use `/api/auth/callback/linkedin` and `openid profile email`. | Complete app and organization checks where required. Confirm the [adapter](https://better-auth.com/docs/authentication/linkedin) receives a stable subject. Email and its verification claim can be absent. No profile import or posting. |
| [Email OTP](https://better-auth.com/docs/plugins/email-otp) | SES transactional subdomain in the chosen region. Verify sender, DKIM, aligned SPF or DKIM and [DMARC](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html). Use IAM to send through SES. | Request [production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) in that region. Test delivery, bounces, complaints, suppression and delayed codes. Configure a monitored reply/support inbox. |

## Server controls and checks

[Auth routes](../server/auth.ts) expose only code sending, verification, social sign-in and exact provider callbacks. The application checks request origin, limits payloads and applies shared database throttles. Codes are protected with a keyed digest, expire after five minutes, rotate on resend and allow three guesses. The resend interval is one minute. The browser receives a cookie and no token in JSON.

A member session lasts up to seven days. Cookie caching and automatic refresh are off. Hosted cookies are host-only, Secure, HttpOnly and SameSite=Lax. Writes recheck the session under lock. Sign out revokes the current session. Sign out everywhere revokes every session. Export and account deletion require sign-in within the last five minutes. Deletion cascades to identities, sessions, projects and versions.

Run `npm test` and `npm run test:e2e` with a disposable loopback PostgreSQL server. [Auth tests](../tests/auth.test.ts) cover rejected access, OTP reuse, expiry, two devices, secure cookies, session revocation and cancelled social redirects. Before release test real callbacks, provider failures, verified and private emails, collision handling, SES delivery, account recovery and revocation on separate workers. Inspect token storage, redacted logs and the reverse proxy's client IP handling. Review the privacy and eligibility flow before real registration.

## Approval tracker

Local verification completed on 30 December 2026. Google, GitHub and LinkedIn each returned to Studio using real provider credentials. All three identities were linked to one member and one workspace. The database check found no stored provider access, refresh or ID tokens. Email codes used fictional addresses and local delivery.

Record progress separately for staging and production. The entries below refer to hosted registrations. The December Mumbai SES sandbox check does not establish readiness in another region. Verify the chosen sending region separately. Store the actual registration IDs and evidence in the private release record.

| Dependency | Owner | Status at planning | Required evidence |
| --- | --- | --- | --- |
| Domain, DNS and support inbox | Operator | Unverified | HTTPS origin, domain control, monitored mailbox and policy URLs |
| Google OAuth | Identity owner | Unverified | External audience, required publishing checks, approved redirect and successful return |
| GitHub OAuth | Identity owner | Unverified | Dedicated OAuth app, exact callback and private-email test |
| LinkedIn OIDC | Identity owner | Unverified | Approved product, scopes, cancellation and missing-email tests |
| SES | Operator | Pending regional verification | Domain authentication, regional production access, delivery and bounce handling |
