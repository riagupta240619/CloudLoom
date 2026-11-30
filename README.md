# CloudLoom — Unified AWS Security Telemetry

CloudLoom combines the **CloudLoom React/TypeScript dashboard** with the **actual SynthoSec cloud log generator** and the **CloudGuardian detection pipeline**. Its single operator console supports **synthetic logs only, real AWS CloudTrail logs only, or both**. The application preserves a source label on every record and sends real and simulated events to separate CloudGuardian correlation workers so synthetic events never contribute to a real AWS correlation chain.

> **Current release status:** Integration code is on `feat/unified-aws-synthetic-ingestion` and includes tests, but AWS end-to-end and Wazuh acceptance testing require an approved AWS account and receiving Wazuh instance. Never treat generated detections as verified incidents. Local Docker endpoints are not a hardened public production deployment.

## Architecture

```text
                 CloudLoom UI (existing React/Vite frontend)
                       │ Source selector: SYNTHETIC / REAL / BOTH
                       │ Manual start / Scheduled start-pause-resume-stop
                       ▼
                 CloudLoom FastAPI gateway
                  │                    │
   SynthoSec cloud generation      AWS CloudTrail -> private S3
   AWS / Azure / GCP scenarios      read-only S3 list/get
                  │                    │
                  ▼                    ▼
           Normalization, source provenance, schema validation
                  │                    │
                  ▼                    ▼
        CloudGuardian SYNTHETIC    CloudGuardian REAL_AWS
          isolated correlation       isolated correlation
                  └──────────┬─────────┘
                             ▼
             CloudGuardian OpenSearch events/incidents
                      + CloudLoom SQLite catalog
                             ▼
        CloudLoom dashboard / incidents / events / JSONL + manifest
                             ▼
               Optional private S3 publishing, optional Wazuh import
```

Components:
- `frontend/`: **original CloudLoom frontend**, adapted to real API data.
- `standalone/`: CloudLoom gateway, CloudTrail S3 read-only collector, idempotent processing, dataset catalog and JSONL+manifest exports.
- `bridge/`: authenticated internal adapter that calls **CloudGuardian's existing** normalization, threat intelligence, correlation, risk and incident modules.
- `vendors/synthosec/`: pinned Git submodule of the original Synthetic-Log-generator.
- `vendors/cloudguardian/`: pinned Git submodule of the original Cloud_Gaurdian.

The SynthoSec cloud generator and CloudGuardian pipeline are not reimplemented. Other SynthoSec engine modules are retained in the submodule but are **not yet exposed through CloudLoom's unified cloud ingestion UI**.

## Windows + Docker: run locally

Prerequisites: **Docker Desktop with Linux containers**, Git, PowerShell, at least ~4 GB free Docker memory. On the first build, Docker needs internet access to pull images and install packages.

```powershell
git clone --recurse-submodules -b feat/unified-aws-synthetic-ingestion https://github.com/riagupta240619/CloudLoom.git
cd CloudLoom

# If this was an existing checkout:
git submodule update --init --recursive

# Creates local .env and random secure internal service tokens.
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1

# Starts the whole development/lab environment. AWS collection is OFF.
docker compose up --build -d
docker compose ps
```

Open **http://localhost:8080**. Select **Cloud Sources** for the three modes, **Log Studio** to generate AWS/Azure/GCP synthetic cloud scenarios, **Event Explorer** to filter by origin, **Incidents** for CloudGuardian findings, and **Datasets** for JSONL + SHA-256 manifests.

To diagnose a startup or network problem:

```powershell
docker compose logs --tail=150 cloudloom synthosec guardian-synthetic guardian-real opensearch
docker compose ps
curl.exe http://localhost:8080/health
curl.exe http://localhost:8080/api/sources/status
```

To stop without erasing the volumes: `docker compose down`. Avoid `docker compose down -v` unless you deliberately want to destroy stored local data.

The local UI is bound to `127.0.0.1:8080` only. Do **not** expose it directly to the public internet. It currently assumes trusted local workstation access. Internal MongoDB, CloudGuardian and OpenSearch ports are not published to the host.

## Enable real AWS CloudTrail logs

Nothing provisions AWS infrastructure automatically and no AWS credentials are checked into Git. **See [docs/AWS_INTEGRATION.md](docs/AWS_INTEGRATION.md)** for IAM read-only policy, CloudTrail trail/S3 bucket prerequisites and local AWS SSO/profile setup. After the approved AWS environment is ready:

1. Fill the local `.env`: `ENABLE_REAL_AWS=true`, `AWS_REGION`, `AWS_CLOUDTRAIL_BUCKET`, `AWS_CLOUDTRAIL_PREFIX`, and `AWS_PROFILE`.
2. Log in to your own AWS SSO/profile on your machine; never paste keys into this repo or chat.
3. Use the optional read-only AWS profile mount:

```powershell
$env:AWS_CONFIG_DIR = "$HOME\.aws"
docker compose -f compose.yaml -f compose.aws.yaml up --build -d
```

4. In **Cloud Sources**, choose **Real only** or **Both**, then **Start manual ingestion**.
5. Download the resulting JSONL/manifest and verify event origin. Enable scheduled polling only if desired.

CloudTrail data in S3 can be delayed; an empty first scan does not prove collection is broken. The collector reads only the configured S3 prefix. AWS data event logging or extra delivery infrastructure can incur charges.

For AWS hosting, use an EC2 **instance role** instead of mounting credentials. The current Compose stack requires additional HTTPS, user authentication, security hardening and cost/budget approval before external deployment.

## API endpoints

| Endpoint | Purpose |
|---|---|
| `GET /health` | Local gateway health |
| `GET /api/sources/status` | Source configuration flags |
| `POST /api/ingest` | `mode=synthetic|real|both`, `provider`, `scenario`, `count`, `max_objects` |
| `GET /api/events` | Latest 2,000 CloudLoom processed events |
| `GET /api/incidents` | CloudGuardian incident verdicts |
| `GET /api/stats` | Total, review, informational, synthetic and real counts |
| `GET /api/datasets` | Dataset manifest listing |
| `GET /api/datasets/{id}/manifest` | Dataset provenance, event count, UTC time range and SHA-256 |
| `GET /api/datasets/{id}/download` | UTF-8 JSONL dataset |
| `POST /api/datasets/{id}/publish` | Optional encrypted private S3 export + expiring links, OFF by default |
| `GET /api/ingestion/status` | Scheduled collection status |
| `POST /api/ingestion/control` | `start`, `pause`, `resume`, `stop` |
| `GET /api/export` | Legacy combined local export |

Example manual combined request (real AWS must be configured first):

```powershell
curl.exe -X POST http://localhost:8080/api/ingest -H "Content-Type: application/json" -d '{\"mode\":\"both\",\"provider\":\"aws\",\"scenario\":\"privilege_escalation\",\"count\":20,\"max_objects\":10}'
```

On PowerShell, prefer `Invoke-RestMethod -Uri http://localhost:8080/api/ingest -Method Post -ContentType application/json -Body (@{mode='synthetic'; provider='aws'; scenario='privilege_escalation'; count=20; max_objects=10} | ConvertTo-Json)` for robust quoting.

## Tests

```powershell
python -m pip install -r standalone/requirements.txt
python -m unittest discover -s tests -v
cd frontend
npm ci
npm run build
```

GitHub Actions workflow: `.github/workflows/ci.yml`. It does not replace a live Docker smoke test, an approved AWS test event or receiving Wazuh `wazuh-logtest` validation.

### Important limitations

- Ingestion is **pull-based**, with manual collection or optional interval-based polling (minimum 60 seconds). It is not a streaming SQS/Kafka pipeline. The included CloudGuardian submodule contains additional original services not started by this Compose configuration.
- The scheduler runs inside one API process and stops on restart; it is not a production durable queue.
- S3 export and real AWS collection default to OFF. Private S3 publishing requires deliberate opt-in and write permission to a chosen prefix.
- JSONL syntax alone does not establish Wazuh rule compatibility; validate the mapping with your Wazuh team (see [docs/WAZUH.md](docs/WAZUH.md)).
- CloudGuardian worker OpenSearch security is disabled **inside the private local Docker network** for lab use. This and the unauthenticated local UI must be hardened for production.
- Retained upstream submodules may have independent attribution/license obligations. Check the source repositories' terms before redistribution.
