# CloudLoom — Unified Synthetic + Real AWS Security Telemetry

CloudLoom is a local security-telemetry workbench. It combines three projects behind one React dashboard:

| Project | Role in CloudLoom | Location |
|---|---|---|
| **CloudLoom** | Dashboard, ingestion gateway, dataset catalogue, exports, scheduler, reconciliation | this repository (`frontend/`, `standalone/`, `bridge/`) |
| **SynthoSec** | Generates synthetic AWS / Azure / GCP cloud audit logs for attack scenarios | `vendors/synthosec` (pinned submodule) |
| **CloudGuardian** | Normalisation, threat intelligence, correlation, risk scoring, incident creation, OpenSearch storage | `vendors/cloudguardian` (pinned submodule) |

You can ingest **synthetic logs only, real AWS CloudTrail logs only, or both**. Every record carries a provenance label (`metadata.origin` = `synthetic` or `real_aws`), and each source is analysed by its **own CloudGuardian process**, so synthetic activity can never join a real AWS correlation chain.

> Synthetic detections are training/test material, not evidence of a real compromise. The Compose stack is a **local lab** (UI bound to `127.0.0.1`, no user authentication, OpenSearch security disabled inside the private Docker network). Harden it before exposing it anywhere.

For the detailed design (data contracts, ID scheme, failure handling, reconciliation) see **[docs/INTEGRATION_ARCHITECTURE.md](docs/INTEGRATION_ARCHITECTURE.md)**.

---

## Personal workspaces (beta, opt-in)

Use personal mode to register individual accounts and connect each user's
own AWS role and Wazuh agent. It isolates workspace catalogues and exposes
an authenticated, origin-scoped Wazuh pull API. This branch is for private
evaluation, not unrestricted public deployment.

```powershell
git submodule update --init --recursive
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
docker compose -f compose.yaml -f compose.personal.yaml up --build -d
```

Open http://localhost:8080. For per-user AWS role assumption, add the
`compose.aws.yaml` overlay with the trusted operator AWS profile mounted.
Read [personal workspace setup and release gates](docs/MULTI_TENANCY.md)
and [Wazuh connector setup](docs/WAZUH.md).

## Bring your own AWS account — XDR developer quick start

CloudLoom is XDR-agnostic. Each authorized developer or team can run an independent installation using their own AWS account, credentials, CloudTrail bucket and export destination. No maintainer AWS account or shared credentials are required. Synthetic-only operation requires no AWS account.

1. Obtain repository access (including the pinned submodules), install Git and Docker, and follow section 2.
2. For real telemetry, use an authorized AWS account with billing controls, an existing CloudTrail trail and private S3 destination. Follow section 3 and the AWS integration guide. AWS storage, requests and additional trail features may incur charges.
3. Configure your own named AWS CLI profile, preferably temporary credentials or SSO where available. Keep credentials in the local AWS credential store; never commit them or share them with other developers. Set the region, bucket, prefix and profile in your local .env.
4. Start the AWS Compose overlay, check /health and /api/sources/status, then run a small real ingestion to verify actual access. A configured status alone does not prove connectivity.
5. In Cloud Sources choose Synthetic only, Real AWS only, or Both. Inspect events and download a dataset before connecting your XDR.

### Integrating any XDR

| Delivery option | How to consume | Availability |
|---|---|---|
| File handoff | Download JSONL from Datasets or Export Centre and import into your XDR | Available now |
| Private S3 | Publish a dataset to your own approved export bucket/prefix; configure your XDR S3 reader to retrieve it | Available, opt-in |
| Local REST API | Poll dataset IDs and download each new dataset once | Available on loopback; remote access requires hardening |

For S3 delivery, use a separate private export location from the CloudTrail input. Configure `ALLOW_S3_PUBLISH=true`, `AWS_EXPORT_BUCKET` and `AWS_EXPORT_PREFIX` in .env and grant only the necessary write permissions to the publisher and read permissions to the XDR identity. Keep public access blocked. Recreate the service with the AWS overlay after configuration changes. Publish explicitly via the dataset UI or `POST /api/datasets/{id}/publish`. Automatic publishing after scheduled ingestion is not currently implemented. Do not share AWS access keys; use scoped identities or the supported short-lived download links.

For local API consumption, an XDR developer can discover datasets using `GET /api/datasets`, retrieve `GET /api/datasets/{id}/manifest`, and download `GET /api/datasets/{id}/download?format=jsonl`. For a one-time catalogue export:

```powershell
curl.exe -o synthetic.jsonl "http://localhost:8080/api/export?format=jsonl&origin=synthetic"
curl.exe -o real-aws.jsonl "http://localhost:8080/api/export?format=jsonl&origin=real_aws"
curl.exe -o combined.jsonl "http://localhost:8080/api/export?format=jsonl&origin=all"
```

The receiving XDR should parse one JSON record per line, preserve `metadata.origin` (synthetic or real_aws), map event identifiers, timestamps and actions to its own schema, verify manifest checksums where applicable, and checkpoint processed dataset IDs. Use origin plus event ID for deduplication. Keep simulated detections separate from real incidents. Validate field mappings and detection compatibility with the receiving team; CloudLoom does not install or configure an external XDR.

**Security boundary:** the current API is unauthenticated and loopback-only. Do not expose port 8080 or OpenSearch publicly. Remote API delivery requires authentication, TLS and network restrictions. Each installation owns its own data and configuration; this is not a hosted multi-tenant service. A graphical AWS onboarding wizard, persistent delivery queue and automated XDR publishing are future enhancements, not current features.

---

## 1. Architecture

```text
                      Browser — CloudLoom React UI (http://127.0.0.1:8080)
        Log Studio · Cloud Sources · Event Explorer · Datasets · Incidents · Export Centre · System Health
                                          │  REST /api/*
                                          ▼
 ┌──────────────────────────── cloudloom (FastAPI, port 8080) ─────────────────────────────┐
 │  /api/ingest  (mode = synthetic | real | both)      scheduler (start/pause/resume/stop) │
 │        │                                   │                                             │
 │  SynthoSec client                  CloudTrail S3 reader (read-only, ETag checkpoints)    │
 │        │                                   │                                             │
 │        └──► normalise + redact + provenance + dedupe (origin:eventID) ◄──┘               │
 │                     │ synthetic events            │ real_aws events                      │
 │  SQLite catalogue  ◄┼── verdicts ─────────────────┼──► datasets, manifests, JSONL/JSON/CSV│
 │  (/data/cloudloom.db)│                            │    reconciliation, recovery          │
 └──────────────────────┼────────────────────────────┼─────────────────────────────────────┘
          X-API-KEY     │ X-Bridge-Token             │ X-Bridge-Token
     ┌──────────────┐   ▼                            ▼
     │  synthosec   │ guardian-synthetic        guardian-real          (bridge/guardian.py +
     │ (FastAPI +   │ GUARDIAN_SOURCE=synthetic GUARDIAN_SOURCE=real_aws  CloudGuardian pipeline)
     │  MongoDB)    │        └──────────────┬──────────┘
     └──────────────┘                       ▼
                               OpenSearch: events, incidents
                      (IDs namespaced "synthetic:" / "real_aws:")

   AWS (optional, read-only):  CloudTrail trail ──► private S3 bucket ──► s3:ListBucket + s3:GetObject
```

### Docker Compose services

| Service | Image / build | Purpose | Host port |
|---|---|---|---|
| `cloudloom` | `Dockerfile` (Node build + Python 3.12) | UI + API gateway, SQLite catalogue | `127.0.0.1:8080` |
| `synthosec` | `vendors/synthosec/backend` | Synthetic cloud log generator (API-key protected) | none |
| `mongodb` | `mongo:7.0` | SynthoSec storage | none |
| `guardian-synthetic` | `bridge/Dockerfile` | CloudGuardian worker for synthetic events only | none |
| `guardian-real` | `bridge/Dockerfile` | CloudGuardian worker for real AWS events only | none |
| `opensearch` | `opensearchproject/opensearch:2.15.0` | CloudGuardian `events` / `incidents` indices | none |

Volumes: `cloudloom-data`, `synthosec-data`, `mongodb-data`, `opensearch-data`. `docker compose down` keeps them; `docker compose down -v` **destroys** them.

### Repository layout

```text
standalone/   server.py (core API, SPA hosting), unified.py (ingestion, datasets, scheduler,
              reconciliation), exporting.py (JSONL/JSON/CSV), core.py (legacy demo generator), dist/ (built UI)
bridge/       guardian.py — authenticated adapter around CloudGuardian's pipeline; Dockerfile
frontend/     React 18 + Vite + Tailwind + TanStack Query dashboard (src/), built output (dist/)
integration/  legacy SynthoSec → Kafka publisher (not used by the Compose stack)
tests/        unit/regression tests (no network, no Docker needed)
docs/         INTEGRATION_ARCHITECTURE.md, AWS_INTEGRATION.md, WAZUH.md, LOCAL_INTEGRATION.md
scripts/      setup.ps1 (creates .env with random secrets), connect-repos.ps1, bootstrap.ps1
vendors/      synthosec, cloudguardian — pinned upstream submodules (not modified here)
```

---

## 2. Installation (Windows + Docker Desktop)

Prerequisites: Docker Desktop (Linux containers, ≥ 4 GB memory), Git, PowerShell. Python 3.12+ and Node 22 are only needed to run tests or rebuild the UI outside Docker.

```powershell
git clone --recurse-submodules https://github.com/riagupta240619/CloudLoom.git
cd CloudLoom
# existing checkout without submodules:
powershell -ExecutionPolicy Bypass -File .\scripts\connect-repos.ps1

# Creates .env with random BRIDGE_TOKEN, JWT_SECRET_KEY and SYNTHOSEC_API_KEY.
# It never overwrites an existing .env. Real AWS stays disabled.
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1

docker compose up --build -d
docker compose ps
```

Open **http://localhost:8080**. Check readiness:

```powershell
curl.exe http://localhost:8080/health
curl.exe http://localhost:8080/api/sources/status
```

Update after pulling new code (volumes are preserved):

```powershell
git pull
git submodule update --init --recursive
docker compose up --build -d            # add -f compose.aws.yaml if you use real AWS (below)
```

Stop: `docker compose down` (keeps data).

---

## 3. AWS configuration (optional, read-only)

CloudLoom never creates AWS resources. It only lists and reads CloudTrail objects under one configured S3 prefix. Full IAM policy, trail and SSO guidance is in **[docs/AWS_INTEGRATION.md](docs/AWS_INTEGRATION.md)**.

1. Have an existing CloudTrail trail delivering to a private S3 bucket.
2. Grant your profile `s3:ListBucket` (restricted to the prefix) and `s3:GetObject` on `AWSLogs/<account-id>/CloudTrail/*` (+ `kms:Decrypt` for SSE-KMS).
3. Edit `.env`:

   ```dotenv
   ENABLE_REAL_AWS=true
   AWS_REGION=<bucket-region>
   AWS_PROFILE=<your-sso-or-readonly-profile>
   AWS_CLOUDTRAIL_BUCKET=<cloudtrail-bucket>
   AWS_CLOUDTRAIL_PREFIX=AWSLogs/<account-id>/CloudTrail
   AWS_CONFIG_DIR=C:/Users/<you>/.aws        # mounted read-only into the container
   ```

4. Sign in and start with the AWS overlay:

   ```powershell
   aws sso login --profile <your-profile>          # if you use IAM Identity Center
   docker compose -f compose.yaml -f compose.aws.yaml up --build -d
   ```

5. **Cloud Sources** should show *AWS CloudTrail S3 — Configured*, and the header badge changes to *Real AWS read-only*.

Optional private S3 publishing of datasets (`ALLOW_S3_PUBLISH=true`, `AWS_EXPORT_BUCKET`, `AWS_EXPORT_PREFIX`) is **off by default** and needs `s3:PutObject` on a separate export prefix.

---

## 4. Using the dashboard

| Page | What it does |
|---|---|
| **Overview** | Live totals (synthetic / real / review / informational), quick links |
| **Getting Started** | Walkthrough and security glossary |
| **Log Studio** | One-click SynthoSec generation (AWS, Azure, GCP scenarios) → CloudGuardian |
| **Cloud Sources** | Choose *Synthetic only* / *Real AWS only* / *Both*; manual ingestion; **scheduled polling** (interval ≥ 60 s, start / pause / resume / stop, cycle count and next run) |
| **Event Explorer** | Filter by origin, search, inspect summary or raw JSON, export JSONL |
| **Datasets** | Each ingestion batch with JSONL / JSON / CSV downloads, SHA-256 manifest, optional S3 publish |
| **Threat Detection / Incidents** | CloudGuardian verdicts and incidents (IDs prefixed `synthetic:` or `real_aws:`) |
| **Security Analytics** | Charts of event mix and risk |
| **Integrations / Export Centre** | Whole-catalogue export as JSONL / JSON / CSV, per source; catalogue reset |
| **System Health** | Service status and **Catalogue ↔ OpenSearch reconciliation** with additive *Re-catalogue* |

Synthetic scenarios by provider: AWS `privilege_escalation`, `data_exposure`, `defense_evasion`; Azure `privilege_escalation`, `secret_harvesting`, `resource_destruction`; GCP `persistence_key`, `firewall_breach`.

---

## 5. API reference

All endpoints are served by `cloudloom` on port 8080. Errors from upstream services return a structured `detail` object: `message`, `service`, `stage`, `status_code`, `upstream_detail` (secrets redacted), `exception_type`, `correlation_id`, `processed_count`, `failed_count`.

| Method & path | Purpose |
|---|---|
| `GET /health` | Gateway + SQLite health |
| `GET /api/sources/status` | Which sources are configured (`synthetic`, `real` with bucket/prefix, `guardian`) |
| `POST /api/ingest` | Run one ingestion. Body: `mode` (`synthetic`\|`real`\|`both`), `provider` (`aws`\|`azure`\|`gcp`), `scenario`, `count` (5–200), `max_objects` (1–25 S3 objects) |
| `GET /api/events` | Latest 2,000 catalogued events with status/reason |
| `GET /api/stats` | `total`, `review`, `informational`, `synthetic`, `real` |
| `GET /api/incidents` | CloudGuardian incidents found in the catalogue |
| `GET /api/datasets` | Dataset list (mode, requested, accepted, errors, `recovered` flag) |
| `GET /api/datasets/{id}/manifest` | Origins, counts, UTC time range, SHA-256 of the JSONL download |
| `GET /api/datasets/{id}/download?format=jsonl\|json\|csv` | Dataset download (default JSONL) |
| `POST /api/datasets/{id}/publish` | Encrypted private S3 export + 15-minute presigned links (disabled unless `ALLOW_S3_PUBLISH=true`) |
| `GET /api/export?format=jsonl\|json\|csv&origin=all\|synthetic\|real_aws` | Whole-catalogue export |
| `DELETE /api/events` | Reset the **local catalogue only** (events, datasets, S3 checkpoints). OpenSearch data is retained |
| `GET /api/ingestion/status` | Scheduler `state`, `mode`, `interval_seconds`, `runs`, `last_run`, `next_run`, `last_result`, `last_error` |
| `POST /api/ingestion/control` | `action` = `start`\|`pause`\|`resume`\|`stop`; for `start` also the ingest fields plus `interval_seconds` (60–86400) |
| `GET /api/reconciliation` | Compare catalogue IDs with each CloudGuardian worker's OpenSearch inventory |
| `POST /api/reconciliation/recover` | Add OpenSearch-only events back to the catalogue (never deletes) |
| `POST /api/generate` | Legacy offline demo generator (`origin=cloudloom`, not analysed by CloudGuardian) |

CSV columns: `eventID, eventTime, eventName, eventSource, provider, origin, synthetic, dataset_id, status, reason, risk_score, incident_id, userType, userName, sourceIPAddress, awsRegion, errorCode`. Cells that begin with `= + - @` are prefixed with `'` to block spreadsheet formula injection.

### Examples (PowerShell)

```powershell
$api = "http://localhost:8080"

# Synthetic AWS privilege escalation, 20 events
Invoke-RestMethod "$api/api/ingest" -Method Post -ContentType application/json `
  -Body (@{mode='synthetic'; provider='aws'; scenario='privilege_escalation'; count=20} | ConvertTo-Json)

# Real CloudTrail only (requires section 3), up to 10 new S3 objects
Invoke-RestMethod "$api/api/ingest" -Method Post -ContentType application/json `
  -Body (@{mode='real'; max_objects=10} | ConvertTo-Json)

# Both sources in one dataset
Invoke-RestMethod "$api/api/ingest" -Method Post -ContentType application/json `
  -Body (@{mode='both'; provider='azure'; scenario='secret_harvesting'; count=15; max_objects=5} | ConvertTo-Json)

# Poll real AWS every 5 minutes, then stop
Invoke-RestMethod "$api/api/ingestion/control" -Method Post -ContentType application/json `
  -Body (@{action='start'; mode='real'; interval_seconds=300; max_objects=10} | ConvertTo-Json)
Invoke-RestMethod "$api/api/ingestion/status"
Invoke-RestMethod "$api/api/ingestion/control" -Method Post -ContentType application/json -Body '{"action":"stop"}'

# Exports
curl.exe -OJ "$api/api/export?format=csv&origin=real_aws"
curl.exe -OJ "$api/api/datasets/<dataset-id>/download?format=json"

# Consistency check between SQLite and OpenSearch
Invoke-RestMethod "$api/api/reconciliation"
```

Example `POST /api/ingest` response:

```json
{"dataset_id":"cl-c834eb2a3075","count":23,"failed_count":0,"persisted_with_warnings":0,
 "duplicates":0,"errors":[],"correlation_id":"a2ceb29814c7","synthetic_received":15,"real_received":8}
```

---

## 6. Duplicate prevention and data guarantees

- **Catalogue key** `origin:eventID`, so the same native event ID can exist once per source and never twice.
- **S3 checkpoints** `(object key, ETag)`; objects are only checkpointed after every real event in them succeeded, so failures are retried. Real collection is bounded to 500 records per cycle and the selected S3 object limit. Reaching a batch limit sets `batch_limit_reached: true` (not an error); manual or scheduled runs continue the remaining work. A single larger object is resumed across cycles using stored event IDs.
- **One ingestion at a time**: manual and scheduled runs share a lock; an overlapping run returns `409`.
- **OpenSearch IDs** are namespaced (`synthetic:<id>`, `real_aws:<id>`), so writes are idempotent upserts.
- **Consistency**: if CloudGuardian stored an event but a later step failed (for example the incident write), CloudLoom still catalogues it and reports `persisted_with_warnings`. A failed analysis chunk no longer discards verdicts for chunks that were already stored. `/api/reconciliation` proves both stores match, per source.
- **Mapping conflicts**: CloudTrail `requestParameters` are polymorphic (an IAM `Principal` can be `"*"` or `{"AWS": …}`). If OpenSearch rejects a document's shape, the bridge stores the complete redacted raw event as a stored-only JSON string (`raw_log_json`) instead of dropping it.

---

## 7. Testing

```powershell
python -m pip install -r standalone/requirements.txt pytest
python -m pytest              # or: python -m unittest discover -s tests -v
cd frontend; npm ci; npm run build
```

The 41 tests need no network, Docker or AWS. They cover ingestion modes, source isolation, deduplication, partial failures, bridge persistence and mapping fallback, reconciliation and recovery, JSONL/JSON/CSV exports, manifests, redaction, CloudTrail parsing and scheduler controls. CI (`.github/workflows/ci.yml`) runs the backend tests, the frontend build and `docker compose config` validation.

Live smoke test after `docker compose up`:

```powershell
Invoke-RestMethod http://localhost:8080/api/ingest -Method Post -ContentType application/json -Body '{"mode":"synthetic","count":5}'
Invoke-RestMethod http://localhost:8080/api/reconciliation   # expect consistent = True
```

---

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `docker compose up` fails with *Run scripts/setup.ps1 first* | `.env` is missing secrets. Run `scripts\setup.ps1` |
| Cloud Sources shows *AWS CloudTrail S3 — Not configured* | `ENABLE_REAL_AWS` must be `true` and both `AWS_CLOUDTRAIL_BUCKET` and `AWS_CLOUDTRAIL_PREFIX` set; start with `-f compose.aws.yaml` |
| Real ingestion returns `502` `service=aws_s3` | Expired SSO session (`aws sso login`), wrong `AWS_REGION`, or missing `s3:ListBucket`/`s3:GetObject`/`kms:Decrypt` |
| *Batch completed — more logs pending* | Normal batch boundary, not an ingestion failure; run another real ingestion or let scheduled polling continue |
| *No new CloudTrail records found* | Every object under the prefix is already checkpointed, or CloudTrail has not delivered yet (often 5–15 min) |
| `409 Another ingestion job is running` | A manual or scheduled run is in progress; retry when it finishes |
| `502` `service=synthosec` | SynthoSec not ready or `SYNTHOSEC_API_KEY` mismatch: `docker compose logs synthosec` |
| `502` `service=cloudguardian:*` with `stage=health_check` | OpenSearch is still starting: `docker compose ps opensearch` |
| Ingestion result lists `Stored … with warning` | CloudGuardian stored the event but a later step failed. The event is catalogued; check `docker compose logs guardian-synthetic guardian-real` |
| System Health shows *Stores differ* | Click **Re-catalogue** (additive). "Not in OpenSearch" rows usually mean the OpenSearch volume was recreated |
| Catalogue cleared by mistake | System Health → Re-catalogue restores everything that is still in OpenSearch |
| Scheduler shows *stopped* after a restart | By design: the scheduler lives in the API process and is not persisted |
| UI shows old screens after an update | `docker compose up --build -d cloudloom`, then hard-refresh the browser |

Useful logs: `docker compose logs --tail=200 cloudloom guardian-synthetic guardian-real synthosec opensearch`.

---

## 9. Limitations

- Pull-based collection (manual or polling ≥ 60 s), not streaming; the scheduler is in-process and stops on restart.
- The local UI/API has no user authentication; it is bound to loopback only.
- Wazuh rule compatibility must be validated by the receiving team ([docs/WAZUH.md](docs/WAZUH.md)).
- Upstream submodules keep their own licences/attribution; check them before redistribution.

