# HTTPS and email sign-in for Udbhavi Studio

GoDaddy holds the registration for `udbhavi.in`. Route 53 hosts its public DNS. The two application stacks, databases, session secrets, storage buckets and release approvals stay separate. Use [the release procedure](DELIVERY.md) and the [launch checklist](RELEASE-CHECKLIST.md) for the actual build and readiness decision.

| Site | CloudFormation stack in Singapore | Email sender | Daily email requests |
| --- | --- | --- | --- |
| https://udbhavi.in | `udbhavi-production` | `login@udbhavi.in` | 100 |
| https://stage.udbhavi.in | `udbhavi-staging` | `stage-login@udbhavi.in` | 20 |

These are the intended settings for the email release. Confirm the deployed phase before telling users registration is open. Both use the same regional SES account and its aggregate delivery limits. Neither sender creates an inbox. The app sends one-time codes only. The API Gateway plan still targets 500 requests per environment per day and three per second, with bursts of six. Review capacity, alarms and abuse reports before increasing traffic.

**Verified 31 December 2026.** SES in ap-southeast-1 reported a verified domain and successful DKIM signing. AWS granted the transactional production access request. Sending was enabled with suppression for hard bounces and complaints. Account approval does not deploy a sender, deliver a test email or open either application.

## DNS ownership and renewal

On 31 December 2026 GoDaddy showed the four assigned Route 53 nameservers. The previous zone held a parked address, a www alias, GoDaddy management records and a DMARC policy. No MX records or active DNSSEC delegation were present. The email policy was preserved. Do not restore the parking addresses. Do not delete the delegated zone or change nameservers as an application rollback.

- Keep the three ACM validation CNAMEs for the root, www and stage, and all three SES Easy DKIM CNAMEs. ACM issued the certificate in us-east-1. Check its renewal status and the Singapore SES domain identity separately.
- After each distribution reports deployed with its matching aliases and certificate, create Route 53 A and AAAA aliases to that distribution. Use the CloudFront hosted zone ID and disable target health evaluation. Never hard-code IP addresses. The www homepage redirects to the production root once the email configuration is installed.
- Confirm the authoritative records and independent recursive results. A cached parking address can persist during propagation. Test HTTPS, certificate names and dates on all three hosts. Check HTTP redirects on the site and HTTPS-only behavior on API paths.
- Verify regional SES production access and the verified identity before opening registration. The operator reviews the SES suppression list and complaints. Investigate unexpected volume or repeated failures, suspend sending if needed, and do not automatically clear suppressed addresses. Never log email bodies, codes, bounce payloads or full recipient addresses.

## Apply in stages

Use a reviewed CloudFormation change set under a temporary operator session. Render each environment separately from the repository root, for example `node infra/delivery/domain.mjs staging tls <private-output-path>`. Validate all generated files, compare the current deployed template and parameters, and investigate drift other than known release alias changes. Do not replace the databases, buckets, gateway, workers or distributions. Keep parameter values and generated artifacts outside Git.

1. **tls** adds the certificate ID, aliases, response headers, IPv6 and HTTP/3 to each existing distribution. Use the UUID from the issued certificate in this AWS account. The private CloudFront gates still apply on the original hosts. New aliases refuse access. Keep every prior parameter including the staging social secret version. Verify the gate, HTTPS and unchanged live versions before adding DNS aliases.
2. **verify** replaces the previous private sign-in configuration with email alone. The API role can only send from its own address on the verified domain. Social login, the personal test sender and private staging inference are disabled for this release. Use a different random 32-byte hex credential per environment. Pass only its SHA-256 hex digest and a short expiry in epoch milliseconds as `ValidationDigest` and `ValidationExpires`. Install the matching `__Host-studio.check` cookie locally on that host with Secure, HttpOnly, SameSite=Lax and Path=/, without a Domain attribute. Never send the deployment probe as that cookie.
3. Promote the reviewed build with the updated [release checks](../infra/delivery/release.py) while the gate is closed. Check both API and preview live aliases for the correct HTTPS origin. The original CloudFront hostname accepts the release probe only on four health-check paths. Only baseline and recovery can retry preview with the old Origin header. The new release must pass with the custom origin. Confirm production approval on the same release run.
4. Rehearse email delivery and sign-in with an approved inbox on each host. Verify replay denial, account isolation, logout, import, save, preview, deletion and recovery with fictional data. Ensure cookies are host-only and private responses use no-store. Check the app and worker content security policies, STS, staging noindex, and denial of direct gateway and anonymous résumé requests. Use the [privacy plan](PRIVACY.md) to review notices, support and data handling.
5. **open** removes only the temporary validation gate and its parameters. Apply after SES approval and the checks above. Verify new sign-in in a clean session and continued cross-site denial. Reapply **verify** with fresh validation parameters if traffic must close again. Roll back the web and Lambda release separately if necessary. Do not reset the database or remove DNS validation records.

Run `node infra/delivery/check.mjs` and `python -B -m unittest discover -s infra/delivery` for infrastructure checks. The public-host tests in [lambda.test.ts](../tests/lambda.test.ts) use disposable PostgreSQL and a mocked SES transport. They cannot confirm delivery, DNS, SES approval or a live deployment.

## Social sign-in on public domains

Use the protected GitHub Actions release for both environments. The optional **social** phase follows **open**. It keeps email sign-in available and allows same-origin POST requests to start sign-in or link an account. Only Google, GitHub and LinkedIn can return through the GET callback paths. Register each exact HTTPS origin followed by `/api/auth/callback/<provider>` at the provider. Use separate Google clients. GitHub and LinkedIn share registrations across these two sites.

The migration runs after package and OIDC checks and before normal version publication. The operator supplies a temporary `SOCIAL_MIGRATION` environment secret separately for each protected environment, bound to the reviewed main SHA. Its base64-encoded JSON contains `target`, `sha`, `version` (Secrets Manager version ID), and temporary STS federation fields `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`, `SESSION_TOKEN`. Production also takes `exists` and a `clients` object containing only the six provider client ID and secret fields. Stage uses its existing secret. Restrict the session to the named stack and change set, API configuration, edge function, distribution reads and required secret operations. Never supply long-lived keys. Remove both inputs after use. Without the input, ordinary releases skip migration.

Review the staging session response, all three provider redirects, invalid callback handling and cross-site denial before approving production. Repeat the checks on production. Complete a real consent round trip with each provider to confirm token exchange. A failed app promotion rolls back aliases separately from CloudFormation. To restore email-only settings, use a reviewed Actions change to revert the stack to **open** and republish the API configuration. Preserve previous secret versions during rollback.
