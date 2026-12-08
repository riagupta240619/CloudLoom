# Personal workspace mode — implementation and release gates

## Local evaluation

This branch adds an opt-in personal workspace mode alongside the existing
single-installation Docker stack. It is a **single-host beta**, not a
production-ready hosted SaaS.

From the repository root:

```powershell
git submodule update --init --recursive
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
docker compose -f compose.yaml -f compose.personal.yaml up --build -d
```

Open http://localhost:8080 (the default allowed request origin is localhost).
Register two distinct accounts and verify that the second starts with zero
events. Account passwords must be at least 12 characters. Sign-out invalidates
the session and reloads the frontend to avoid sharing React Query caches.

For AWS, mount the operator's local AWS credential profile with the existing
overlay (the application uses it only as the trusted STS caller in personal mode):

```powershell
$env:AWS_CONFIG_DIR = "$HOME\.aws"
docker compose -f compose.yaml -f compose.personal.yaml -f compose.aws.yaml up --build -d
```

See [AWS_INTEGRATION.md](AWS_INTEGRATION.md) and the personal AWS section below.
A configured operator identity is required to assume user-provided roles.
No AWS account is required for synthetic mode. Do not commit credentials.

## What is implemented

- Email/password registration and login; scrypt password hashes, opaque
  hashed session tokens, expiry, revocation, HttpOnly cookies and exact
  Origin checks for browser mutations. A basic persistent attempt limiter.
- Each account receives an opaque server-generated workspace ID. The
  catalogue is stored in a **separate SQLite file per workspace**, rather
  than PostgreSQL at this stage. Existing local data remains untouched.
- The private bridge requires workspace identity in personal mode, namespaces
  document IDs, filters inventory and document recovery, and keeps independent
  upstream correlation-engine instances per user and source. Shared internal
  OpenSearch and SynthoSec services are not externally exposed.
- Per-workspace AWS configuration using short-lived AssumeRole credentials
  and a unique external ID. No global AWS connection fallback in personal mode.
- Per-workspace in-process scheduled ingestion (maximum 20 active jobs;
  global ingestion lock serializes processing). Jobs stop on restart.
- User-specific Wazuh pull tokens, separate tokens for real and synthetic
  telemetry, rotation and revocation, paginated dataset listing and
  origin-filtered download/manifest API. The receiving connector is
  outbound-only and stages JSONL to the user's enrolled Wazuh agent.
- Personal dashboard, Cloud Sources and Integrations screens. Original
  local mode remains available by running the base Compose file only.

## AWS onboarding (bring your own account)

1. The operator provisions a trusted AWS identity permitted to assume the
   specifically authorized customer read-only roles. Use an IAM role or
   short-lived local development profile; do not use an administrator role.
   Supply the exact operator principal ARN to the user out-of-band.
2. In CloudLoom > Cloud Sources copy the unique external ID. The AWS account
   owner creates a role trusting the specific operator principal for
   sts:AssumeRole with a StringEquals sts:ExternalId condition matching that
   value. The role grants s3:ListBucket restricted to the approved prefix and
   s3:GetObject on that prefix; include scoped kms:Decrypt only if necessary.
3. Enter the role ARN, bucket region, private CloudTrail bucket, and
   AWSLogs/<role account ID>/CloudTrail. This beta supports one same-account
   CloudTrail bucket per workspace, not organization trails or cross-account
   bucket owners. The server verifies role assumption and listing with the
   expected bucket owner; run a small real ingestion to test object access.
4. Disconnect to stop future collection (an already-running request may
   finish). Revoke the AWS role trust or permissions in AWS if access must
   be cut off immediately. Previously stored logs remain in the workspace.

## Wazuh onboarding

See [WAZUH.md](WAZUH.md). A token is specific to a workspace and one origin.
A token is shown only at creation; rotating it revokes the previous token
for that origin. No Wazuh manager credentials are held by CloudLoom.

## Release gates and limitations

Do not deploy this beta as an unrestricted public SaaS. For a limited pilot
use a trusted private network, HTTPS reverse proxy, exact public origin,
secure cookies, rate limits, retention and monitoring. The base Compose API
without the personal overlay is unauthenticated and must remain loopback-only.

Remaining production work: email verification, password recovery, OAuth,
persistent job queue, quotas and account deletion, database migrations and
backup/restore, independent storage/retention policies, security review of
upstream generator persistence and all upstream rule state, OpenSearch
security and index-level access controls, deployment hardening, Wazuh
manager-confirmed acknowledgements and alert sync, original versus enriched
format choice, optional tenant-scoped S3 publishing (currently disabled
rather than falling back to the operator's bucket). Files published to a
Wazuh spool are not proof of manager receipt or alerts.

Run two-account end-to-end tests including real role assumption with two
authorized AWS accounts and actual Wazuh ingestion. Verify cross-tenant
correlation and reconciliation at the pinned upstream submodule revision;
the per-user correlation-engine cache is bounded and evicted state is lost.
Review user registration abuse, DoS limits and secure credential handling
before any public exposure.
