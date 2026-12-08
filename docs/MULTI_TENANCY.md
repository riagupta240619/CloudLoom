# Multi-user CloudLoom migration (design and acceptance gates)

Status: planned; this branch does not implement hosted multi-tenancy.

The existing Compose stack is a trusted, loopback-only, single-installation lab.
Its SQLite catalogue, AWS configuration, scheduler, SynthoSec storage, OpenSearch
indices and stateful CloudGuardian pipeline are shared. Adding a login page or
filtering frontend results does not create tenant isolation. Keep the existing
deployment private until all isolation tests pass.

## Intended contract

Each authenticated user automatically receives one personal workspace. The
server derives workspace identity from the verified session, never a client
supplied owner identifier. Each workspace independently owns its events,
datasets, incidents, AWS connections, scheduler, exports and Wazuh destinations.
Synthetic generation does not require AWS or Wazuh. Wazuh is optional and
connects to the user's existing installation, not a shared bundled manager.

## Migration sequence

1. Introduce identity and server-side sessions using a supported identity
   provider; verify token issuer, audience, signature and expiry. Require
   authorization at every API and export endpoint. Add secure session handling,
   CSRF protection for cookie-authenticated mutations, login throttling,
   account recovery and logout.
2. Move the catalogue into PostgreSQL. Add workspace IDs and compound primary
   and foreign keys for datasets, events, checkpoints, schedules, and deliveries.
   Enforce row-level policies and per-request transactions. Legacy data must
   be explicitly assigned to its original owner, never copied to new accounts.
3. Isolate the security pipeline, including correlation state and caches,
   by workspace and origin. Use private OpenSearch indices or enforced tenant
   access policies, namespaced event and incident identifiers, and authenticated
   internal calls. Scope SynthoSec storage and reconciliation inventories too.
4. Store per-workspace cloud connection metadata. Use AWS STS AssumeRole with
   a unique external ID per connection, scoped S3 read permissions, region,
   bucket and prefix. Verify access and account identity before activation.
   Do not request AWS passwords or long-lived access keys. Isolate checkpoints
   by workspace and connection; don't reuse one AWS session across users.
5. Replace the global scheduler with persistent, workspace-scoped jobs and
   bounded concurrency. Derive job identity from the stored authorized record.
6. For hosted Wazuh delivery, extend the local pull connector with revocable,
   hashed, read-only workspace/destination credentials and a paginated,
   tenant-authorized delivery queue. The local client uses outbound HTTPS
   and keeps Wazuh manager credentials off CloudLoom. Persist cursor and
   acknowledgement state; distinguish staged files from manager-confirmed
   receipt. A direct manager API adapter is optional after version, TLS,
   SSRF, authorization, and network-policy review. Keep synthetic delivery
   opt-in and separate from production response automation.
7. Add sign-up/login, Cloud Sources onboarding, user-specific dashboards,
   integration settings, connection testing, delivery history, disconnect and
   account deletion. Preserve existing local functionality as a distinct
   deployment mode, not an unauthenticated fallback in hosted mode.

## Release-blocking acceptance tests

- Two users cannot access one another's data by guessing IDs, altering request
  fields, downloading exports, querying reconciliation, or calling internal APIs.
- Simultaneous events with equal native IDs in two workspaces and two origins
  remain distinct; no correlation chain or risk verdict crosses boundaries.
- Two AWS accounts use different assumed roles, bucket scopes and checkpoints.
  Wrong-account or unauthorized prefixes are rejected.
- Separate connector tokens cannot read another workspace's queue. Revoked or
  expired credentials fail closed. Retries and reconnects do not silently lose
  data or replay acknowledged deliveries.
- No sensitive credentials appear in logs, exports, browser storage or source.
- Account deletion removes only the authorized workspace's data and revokes
  jobs and connectors; backups and retention follow documented policy.
- Run integration tests with two test users, two authorized AWS connections,
  and a receiving Wazuh lab. Validate actual ingestion separately from file
  publication and rule-based alert creation.

The local Wazuh handoff implemented in this branch is an independent first
step. It is not an implementation of the hosted features above.
