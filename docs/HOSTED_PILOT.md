# Single-VM hosted pilot: Vercel + CloudLoom

This deployment preserves the actual SynthoSec and CloudGuardian submodules and both isolated guardian processes. It is an **invite-only, single-host evaluation**, not an unrestricted public SaaS. Do not ingest real customer telemetry until the release gates in [MULTI_TENANCY.md](MULTI_TENANCY.md) are verified. No provider secrets belong in Git.

## Prerequisites

- A Linux VM with Docker Engine and Compose v2, persistent disk, at least 4 GB available RAM (8–12 GB recommended), enough disk for builds and log retention, and architecture-compatible images. Confirm actual provider quota/credits before provisioning.
- A distinct backend DNS hostname pointing to the VM, with inbound HTTPS (443) and HTTP (80) for Caddy's certificate issuance. Restrict SSH to the operator. Do not expose ports 8080, 8000, 8001, 9200 or 27017.
- A Vercel Vite project built from the **deploy/vercel-cloud-vm-pilot** branch, root directory `frontend`, Node 22, install `npm ci`, build `npm run build`, output `dist`. Do not point the project to the unauthenticated main branch.
- The exact stable HTTPS frontend origin, not an arbitrary changing preview hostname.

## Backend

On a fresh VM, after Docker is installed:

```bash
git clone --branch deploy/vercel-cloud-vm-pilot --recurse-submodules https://github.com/riagupta240619/CloudLoom.git
cd CloudLoom
sudo sysctl -w vm.max_map_count=262144
python3 scripts/setup_hosted.py --frontend-origin https://YOUR_FRONTEND_HOST --backend-host YOUR_BACKEND_DNS_HOST
docker compose -f compose.yaml -f compose.personal.yaml -f compose.hosted.yaml config --quiet
docker compose -f compose.yaml -f compose.personal.yaml -f compose.hosted.yaml up --build -d
docker compose -f compose.yaml -f compose.personal.yaml -f compose.hosted.yaml ps
```

Persist the OpenSearch kernel setting using the VM administrator's supported sysctl configuration. The bootstrap script generates separate random service credentials, edge token, and enrollment invitation in a mode-0600 ignored .env; it refuses to overwrite any existing .env. Add optional SMTP settings privately if you want email verification. Review storage usage and set a retention policy before onboarding other users.

Caddy forwards only the API and health paths; Docker exposes internal database/worker ports only on the Compose network, and the gateway's original port remains loopback-only. The hosted gateway fails closed if personal mode, HTTPS origin, secure cookies, invitation, or edge token is missing.

## Frontend and edge authentication

Set the following environment variables in Vercel for the intended environment, **not** as VITE_ variables:

| Key | Value |
| --- | --- |
| CLOUDLOOM_BACKEND_URL | The HTTPS backend origin, without a trailing slash |
| CLOUDLOOM_EDGE_TOKEN | The matching random value from the VM .env (sensitive) |

Do not copy secrets into chat or source control. Do not include the enrollment invitation in Vercel environment variables; share it only with trusted pilot users. The route configuration proxies /api/* and /health to the backend, sets the edge-auth header server-side, and serves React routes through the SPA fallback. The API's origin and cookie protections remain enabled. Keep deployment protection on until verified; check whether the Wazuh connector needs an authorized bypass or the approved stable hostname.

Deploy the reviewed branch, not the main branch. Ensure the actual deployment origin exactly matches CLOUDLOOM_PUBLIC_ORIGIN before testing account mutations. If the origin changes, update .env privately and recreate the CloudLoom container. Do not add wildcard CORS or disable secure cookies.

## Verification

1. Verify backend HTTPS /health returns 200; a direct /api/account/mode request without gateway token must return 403.
2. Verify frontend /api/account/mode is JSON with multiuser and invite_required both true. Verify an API call without a user session returns 401.
3. Register two different trusted pilot accounts with the invitation, log in/out, and verify their catalogues remain separate.
4. Generate 5–20 synthetic events and verify ingestion, recovery, source provenance, dataset export and reconciliation.
5. Confirm the second account cannot list or retrieve the first account's datasets or correlation inventory.
6. Configure AWS via a scoped operator IAM identity/role and the per-user AssumeRole external ID (MULTI_TENANCY.md). The hosted overlay sets AWS_EC2_METADATA_DISABLED=true by default; for an EC2 instance-role operator, explicitly opt in only after configuring secure IMDSv2. Alternatively use the read-only AWS credentials mount in compose.aws.yaml for a properly scoped temporary operator profile. No AWS credentials are necessary for synthetic mode.
7. Test the Wazuh pull connector against the intended HTTPS frontend with a scoped connector token. Verify that the actual receiving Wazuh manager ingests the dataset; connector staging alone is not confirmation.
8. Restart the stack and verify accounts, logs and datasets persist. Test backups, recovery, retention and capacity.

The existing public release gates remain open until the two-account, AWS, Wazuh and full Docker integration tests actually pass. Never run this pilot as an unrestricted production service.
