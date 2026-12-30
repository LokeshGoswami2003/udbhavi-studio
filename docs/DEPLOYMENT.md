# Legacy single-host release runbook

> **Archived deployment path.** The manual EC2 workflow and the commands below describe a SQLite pilot. Do not use them to deploy the public beta. The existing local backup instructions still apply to local SQLite files.

Start with the [current operations handbook](OPERATIONS.md). For the hosted release, follow the [launch order](ROLLOUT.md), [Lambda delivery and rollback plan](AWS-ROLLOUT.md#deployment-and-rollback), [Neon recovery procedure](POSTGRES.md#backup-and-recovery-drill) and [release checklist](RELEASE-CHECKLIST.md). The [Lambda delivery runbook](DELIVERY.md) covers the current workflow.

See [credential boundaries](ACCESS.md) for the runtime role example, the separation between deployment and model access, and local setup.

## CI and release flow

[Verify studio](../.github/workflows/ci.yml) runs on pull requests and main pushes. It checks tracked files and configuration names, installs from the lockfile, checks types, tests the API and PDF, builds the client, exercises Chromium, checks shell syntax and audits runtime dependencies. It packages only dist, server, shared and the npm manifests. A second release check inspects the archive paths before upload. Test data is synthetic. The CI job has read-only repository access.

The retired EC2 workflow used a manual main-branch deployment. It runs the same checks, downloads that run’s verified artifact and obtains a short-lived AWS role session. The release goes to a private S3 prefix. Systems Manager runs a preinstalled activation script on exactly one configured instance. The script verifies the digest, installs locked runtime packages as a non-root user, switches the current symlink, restarts systemd and probes the local server. A failed local health check attempts to switch back to the previous release. A failed external check fails the workflow and requires investigation. A first deployment has no previous release to restore.

## One-time preparation per environment

1. Agree on spend, region, operator, retention and an alarm threshold. Estimate EC2, EBS, backups, public IPv4, DNS, data transfer and model use separately. Use distinct staging and production targets. Keep the first stage private, with synthetic content and ENABLE_BEDROCK=false.
2. Create an encrypted Linux EC2 host with sufficient memory for Node, concurrent password hashing and the PDF renderer. Start with one process. Require IMDSv2. Expose HTTPS via a trusted TLS proxy. Keep 3030 on loopback. Restrict access to pilot testers at the edge. Use SSM for administration. Supply outbound access to SSM, S3 and npm and, if enabled, Bedrock. No inbound SSH is required.
3. Create a private, versioned S3 release bucket with public access blocked, server-side encryption, TLS-only access and a release retention policy. The instance role needs SSM managed-instance permissions and GetObject on its studio/ prefix. Keep database backups in a separate restricted location. The application needs no S3 write permissions. When enabling AI, authorize only the selected inference profile and its destination model resources.
4. Install Node 24.11+ at /usr/bin/node, npm, AWS CLI v2, curl, util-linux, tar, the SSM agent, systemd and Caddy. Create a locked system user and group named studio. Install [studio.service](../infra/studio.service) in /etc/systemd/system and [activate.sh](../infra/activate.sh) as root-owned /usr/local/sbin/studio-activate with mode 0755. Run systemctl daemon-reload and enable studio. Adapt [the Caddy example](../infra/Caddyfile.example) for your host and TLS setup. Set a root-owned /etc/studio.env with mode 0600.

~~~ini
PORT=3030
PUBLIC_ORIGIN=https://studio.example.com
ENABLE_BEDROCK=false
AWS_REGION=ap-south-1
BEDROCK_MODEL_ID=in.moonshotai.kimi-k3.1
~~~

5. Configure GitHub environments named staging and production. Restrict deployment branches to main, require review for production and protect changes to workflows. Set the following environment variables in GitHub.

| Variable | Value |
| --- | --- |
| AWS_DEPLOY_ROLE | Environment-specific role ARN |
| RELEASE_BUCKET | Private bucket name, without a scheme |
| INSTANCE_ID | Managed target instance ID |
| STUDIO_ORIGIN | Public HTTPS origin without a trailing slash, reachable for the health check |

6. Follow [GitHub’s AWS OIDC guidance](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws). Bind the audience to sts.amazonaws.com and the exact subject for the repository and environment, checking whether the repository uses an ID-based subject. Avoid wildcard repositories. Grant only PutObject for that release prefix, SendCommand for the named instance and AWS-RunShellScript document, and GetCommandInvocation for status. Treat this privileged SSM capability as host administration. A dedicated SSM document restricted to validated release parameters is preferable before broadening deployment access.
7. Verify /var/lib/studio resides on encrypted persistent storage. Restrict access to the service user. Arrange a daily consistent SQLite backup with the SQLite backup API or CLI .backup, encrypt off-host, and rehearse a restore on an isolated host. Do not copy only the live database file while WAL writes are active.

## Deploy and verify

- Run Deploy studio against staging from main. Check the SHA, CI artifact and OIDC environment before approval. Inspect the SSM result, systemd service and the external /health endpoint.
- Sign up with a test account. Create an imported project, edit, export, restore, sign out and back in. Confirm a second account cannot access the project. Test a multi-page input and a disabled model. Compare extracted PDF text and links with the preview.
- Before production, verify a backup, record the last working release directory and freeze incompatible schema changes. Use the same reviewed commit on main. Production reruns verification and builds its own bundle, so check the digest for that run.
- Monitor response errors, render duration, disk, memory, sign-in failures and model counts. Never log cookies, uploaded text, prompts or provider responses. Review old releases and failed installations for disk use.

## Recovery

For a broken external check, inspect proxy TLS, DNS and local health first. If the app is unhealthy, use an authorized SSM session to relink /opt/studio/current to the known good release under /opt/studio/releases, restart studio, and repeat both health probes. The activation script performs this automatically only for a failed local check with a previous release. Switching code cannot reverse data changes. Stop writes and use the tested backup procedure if a future migration is incompatible. Prefer additive migrations until old releases are retired.

For unexpected inference spend, disable ENABLE_BEDROCK in the service environment and restart the service. Restrict the instance role if necessary. The local editor, imports and PDF remain available. Billing alarms do not enforce hard spend limits.


## Verified local backups

Run `npm run backup -- /private/encrypted/studio-2026-12-27` from the deployed release with `DATA_DIR` set to the live data directory. Supply a new directory under an existing restricted parent for each run. The command uses the SQLite backup API, checks integrity, foreign keys and current versions, then writes a VERIFIED marker. An existing destination fails closed. Treat missing markers as incomplete backups.

The snapshot contains account records, password hashes, session digests, chat logs and résumé contents. Use encrypted storage and restrict access. The command provides no encryption, schedule or off-host transfer. Define backup expiry and account deletion handling before storing real applicant data.

For a rehearsal, copy a verified snapshot to a new isolated directory. Run the matching release against that copy with Bedrock disabled and no public traffic. Confirm the expected project, version history and export with a fictional test account. Revoke restored sessions and reconcile deletions before making any restored database available to users. Record elapsed recovery time. Never replace a live database in place while the app is running.

## Optional Kimi check

CI runs without AWS credentials. Use fictional applicant details for any live staging check.

Chat may use up to three billable attempts in one turn. Forward streaming responses without buffering. Check that the chat shows progress before the final project arrives and that stopping a pending turn cancels upstream work. The JSON endpoint remains available for clients that omit the streaming Accept header.
