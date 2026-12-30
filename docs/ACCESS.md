# Access and credential boundaries

For hosted Studio, follow the [Lambda credential boundaries](AWS-ROLLOUT.md#credential-boundaries) and [in-app authentication plan](AUTHENTICATION.md). Staging and production use separate Lambda execution roles. The owner’s GitHub approval promotes a build to private production. Each site has a separate probe header. Staging also accepts a [temporary browser credential](AUTHENTICATION.md#renew-private-browser-access) for social sign-in. Keep real IDs, secret values, access evidence and account inventories outside Git. ChatGPT access is outside launch scope.

## GitHub deployment access

The [delivery runbook](DELIVERY.md#setup-status-on-30-december-2026) records the verified AWS trust configuration and successful identity checks. The build job has read-only repository access. Only the delivery job requests a GitHub OIDC token for the selected environment. It uses the environment's `AWS_ACCOUNT_ID` to request a 30-minute AWS session. No long-lived AWS keys are needed in GitHub.

## Application access before launch

- Keep PR tests on disposable PostgreSQL and fictional data with no AWS or Neon production access.
- Resolve scoped Neon, Better Auth and provider secrets through Secrets Manager. Keep the runtime URL separate from the migrator’s direct connection. Never embed secrets in web assets, templates or workflow logs.
- Restrict the API role to its secrets, SES and explicitly enabled Bedrock calls. Keep inference out of preview, cleanup and deployment roles. Verify streaming permissions and the independent Bedrock region before enabling hosted chat.
- Verify operator MFA, recovery, rotation and access revocation before provisioning. Review older host policies before reuse. They do not grant the intended Lambda permissions.

## Current local and legacy tooling

Use the local app and AWS SDK credential resolution. No additional Bedrock API key is required. The Node server uses the Converse API with the India Kimi K3.1 profile. The browser calls the app API. It does not receive AWS credentials. See [AWS guidance on temporary credentials](https://docs.aws.amazon.com/bedrock/latest/userguide/security_iam_service-with-iam.html).

| Environment | Where configuration lives | Where credentials come from |
| --- | --- | --- |
| Local | Git-ignored .env with ENABLE_BEDROCK, BEDROCK_REGION and BEDROCK_MODEL_ID. Optional AWS_PROFILE selects a named profile. | AWS SDK on the server resolves the signed-in profile. Prefer temporary credentials from IAM Identity Center. Never add access keys or a Bedrock token to .env or a VITE_ variable. |
| Pull request and main CI | Synthetic test data, disposable PostgreSQL 17 and simulated Lambda requests. | No AWS access is needed. The build has read-only repository access. |
| Legacy manual release job | GitHub environment variables AWS_DEPLOY_ROLE, RELEASE_BUCKET, INSTANCE_ID and STUDIO_ORIGIN. These are identifiers, not passwords. | Short-lived AWS role session from GitHub OIDC. Scope trust to the repository and environment. The deploy role does not need model access. |
| Legacy EC2 pilot only | Root-owned /etc/studio.env contains non-secret settings. Use PUBLIC_ORIGIN for HTTPS cookies. | The EC2 instance role can invoke only the intended model profile and fetch the correct release. Keep model access off until tested in staging. Store future OAuth client secrets outside Git and the browser in a managed secret store. |

Run `npm run check:release` before pushing. CI repeats it and inspects the packaged archive before uploading. The script checks paths, a short list of credential formats and allowed environment variable names. It cannot detect all private content. Review the staged diff and screenshots. Keep original documents, user data and secrets outside the release. In case of accidental exposure, disable or rotate the credential first, check for unauthorized use, remove any affected artifacts and address Git history separately.

[The sample role policy](../infra/bedrock-runtime-policy.example.json) is a starting point for the application role only. Replace ACCOUNT_ID at provisioning time and recheck the [current model routing](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-moonshot-ai-kimi-k3-1-highspeed.html). It covers streaming and ordinary calls through the Mumbai profile, the default project and the Mumbai and Hyderabad destinations. Confirm the policy in an isolated staging account. Do not attach the policy to a GitHub runner. The [legacy deployment runbook](DEPLOYMENT.md) covers the separate release role and instance permissions.

## ChatGPT decision

Existing local login and Bedrock editing can ship independently of OpenAI. For the hosted product, register interest early through the [Sign in with ChatGPT form](https://openai.com/form/sign-in-with-chatgpt-interest/). [Hosted website access](https://developers.openai.com/siwc/website) is limited. Ask about both identity and permission to use eligible ChatGPT plans. Approval for one capability does not imply the other. An eligible [local or open-source integration](https://developers.openai.com/siwc/token-sharing-open-source) uses a different authorization flow. Public repository visibility alone does not qualify a hosted service.

### Draft product description for the form

Udbhavi Studio is a résumé editor for students, career changers and experienced professionals. Users can start with guided questions or import an existing résumé, compare templates and review a proposed change before applying it. A PDF renderer checks page fit. We would like to offer optional Sign in with ChatGPT on the hosted web app and, with separate user consent, eligible ChatGPT plan usage for résumé revisions through the Responses API. We do not need access to ChatGPT conversation history. Manual editing and export remain available independently of model access.

### Before enabling the integration

- Confirm the launch domain, callback URLs, support contact, data retention and deletion process. Request only approved scopes. Do not share private application data in the interest form.
- Link an account with verified issuer and subject after explicit confirmation. Store server credentials in a managed store and implement token expiry and revocation.
- Offer a clear choice between server-funded Bedrock and an authorized Responses provider. Never forward one provider’s access token to another or switch billing sources silently.
- Test denied consent, expired authorization, disconnected accounts, quota exhaustion and deletion of stored provider references.
