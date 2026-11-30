# CloudLoom ⇄ SynthoSec ⇄ CloudGuardian — Technical Integration

This document explains how the three projects are joined: process boundaries, data contracts, identifiers, failure handling, consistency guarantees and security controls. It is written for engineers who maintain or extend the integration.

## 1. Design principles

1. **Reuse, don't re-implement.** SynthoSec's cloud scenario engine and CloudGuardian's pipeline (normaliser → threat intel → correlation → risk → alerting → OpenSearch) run unmodified from pinned submodules. CloudLoom only adds a gateway (`standalone/`) and a thin adapter (`bridge/guardian.py`).
2. **Provenance is never inferred.** Only CloudLoom labels events. Anything read from the configured S3 prefix is `real_aws`, and anything returned by SynthoSec is `synthetic`. Clients cannot choose the label.
3. **Hard source isolation.** CloudGuardian's correlation engine keeps state in memory. Two separate bridge processes (`guardian-synthetic`, `guardian-real`) guarantee that synthetic events can never complete a real correlation chain, and the reverse.
4. **Nothing valid is silently dropped, and nothing is deleted.** The SQLite catalogue and OpenSearch must agree. Recovery is additive only.
5. **Least privilege.** Read-only S3, internal services unexposed, shared-secret authentication between containers, and secrets redacted in payloads and error messages.

## 2. Components and trust boundaries

| Component | Code | Talks to | Authentication |
|---|---|---|---|
| CloudLoom UI | `frontend/src` | CloudLoom API (same origin) | none (loopback-only lab) |
| CloudLoom API | `standalone/server.py`, `unified.py`, `exporting.py` | SynthoSec, both bridges, AWS S3 | — |
| SynthoSec API | `vendors/synthosec/backend` | MongoDB | `X-API-KEY` = `SYNTHOSEC_API_KEY` |
| CloudGuardian bridge ×2 | `bridge/guardian.py` + `vendors/cloudguardian/backend/app` | OpenSearch | `X-Bridge-Token` = `BRIDGE_TOKEN` (≥ 32 chars, constant-time compare) |
| OpenSearch | Compose service | — | private Docker network only |
| AWS S3 | boto3 default credential chain | — | read-only profile mounted read-only (`compose.aws.yaml`) |

Only `127.0.0.1:8080` is published to the host. The bridges refuse to start unless `GUARDIAN_SOURCE` is `synthetic` or `real_aws` and `BRIDGE_TOKEN` is long enough. Their OpenAPI and docs endpoints are disabled.

## 3. Ingestion flow (`POST /api/ingest`, `perform_ingest`)

```text
1  acquire INGEST_LOCK (non-blocking; 409 if busy)      ← shared by manual and scheduled runs
2  validate configuration for the requested mode
3  synthetic:  POST synthosec /api/generate/cloud {provider, scenario_type, count}
   real:       list S3 prefix → skip (key, ETag) already in s3_checkpoints
               → get ≤ max_objects objects (≤ 12 MiB, ≤ 500 events/run)
               → decode .json.gz/.json/.jsonl/.ndjson → require eventID, eventTime,
                 eventSource, eventName, userIdentity
4  normalize(): redact secrets, fill eventID/eventTime/eventName/eventSource/userIdentity,
               set provider and metadata {origin, synthetic, dataset_id, ingested_at, source_project}
5  dedupe on "origin:eventID" within the batch and against the catalogue
6  _analyze(): split by origin, 40-event chunks → that origin's bridge /analyze
7  store verdicts in SQLite (events + datasets); checkpoint S3 objects only if no real event failed
8  release lock; return counts, errors and correlation_id
```

### 3.1 Normalised event contract

The CloudTrail fields are preserved as delivered. CloudLoom adds:

```json
{
  "eventID": "<native id>", "eventTime": "<UTC ISO-8601>", "eventName": "...", "eventSource": "...",
  "userIdentity": {"type": "...", "userName": "..."}, "provider": "AWS",
  "metadata": {
    "origin": "synthetic | real_aws", "synthetic": true, "dataset_id": "cl-xxxxxxxxxxxx",
    "ingested_at": "...", "source_project": "SynthoSec | AWS CloudTrail S3",
    "guardian": {"incident_id": "synthetic:INC-…", "risk_score": 80, "status": "review | informational",
                 "warning": "optional — only when stored with a CloudGuardian warning"},
    "recovered_from_opensearch": true
  }
}
```

`metadata.guardian` is added after analysis. `recovered_from_opensearch` appears only on events restored by reconciliation. Keys such as `password`, `secretAccessKey`, `sessionToken`, `authorization`, `accessKeyId`, `privateKey` and `clientSecret` are replaced by `[REDACTED]` at any depth.

### 3.2 Identifier scheme

| Store | Key | Example |
|---|---|---|
| SQLite `events.id` | `origin:eventID` | `real_aws:9f1c…` |
| OpenSearch `events/_id` | `GUARDIAN_SOURCE:eventID` | `real_aws:9f1c…` |
| OpenSearch `incidents/_id` | `GUARDIAN_SOURCE:<CloudGuardian incident id>` | `synthetic:INC-20261130-ab12cd34` |
| S3 checkpoint | `(object_key, etag)` | — |

Because the namespaces match, the two stores can be compared ID by ID, and re-processing the same native event is an idempotent upsert.

## 4. Bridge contract (`bridge/guardian.py`)

| Endpoint | Request | Response |
|---|---|---|
| `GET /health` | — | `{"status":"ok"}` or 503 if OpenSearch is down |
| `POST /analyze` | `{"events":[normalised events]}` (1–700), all with `metadata.origin == GUARDIAN_SOURCE` (else 400) | `{"results":[…], "processed_count", "failed_count", "correlation_id"}` |
| `GET /inventory` | — | `{"source", "count", "ids":[…]}` — every `events` ID with this source's prefix (`search_after` paging) |
| `POST /documents` | `{"ids":[…]}` (≤ 500, own prefix only, else 400) | `{"documents":[_source …]}` |

For each event `/analyze` runs `incident_pipeline.process_event`, normalises timestamps to ISO-8601, namespaces the IDs, then persists:

1. **Event** → `events` index, then verifies with `exists` (CloudGuardian's `save_event` swallows indexing errors, so existence is checked explicitly).
2. **Incident** (if `is_incident`) → `incidents` index, only when no document with that ID exists yet, so analyst notes are never overwritten.

Result per event:

```json
{"ok": true,  "event_id": "synthetic:…", "status": "review|informational", "reason": "...",
 "incident_id": "synthetic:INC-…", "risk_score": 80, "raw_log_fallback": false}
{"ok": false, "event_id": "…", "status": "error", "stage": "pipeline_processing|output_normalization|event_persistence|incident_persistence",
 "reason": "<redacted>", "event_persisted": true, "verdict_status": "review", "incident_id": "…", "risk_score": 80}
```

The bridge answers HTTP 502 only when **no** event was processed **and** none was persisted. Otherwise CloudLoom needs the per-event results to keep the stores consistent.

### 4.1 Mapping-safe fallback

OpenSearch maps new fields dynamically, and the first document to use a field fixes its type. CloudTrail `requestParameters` and `responseElements` are polymorphic. In the observed failure, real `PutBucketPolicy` events (CloudTrail's own bucket policy, `"Principal": {"Service": …}`) fixed `raw_log.requestParameters.bucketPolicy.Statement.Principal` as an object. SynthoSec's `"Principal": "*"` was then rejected, so **real-AWS data broke synthetic persistence** in the shared index.

`_persist()` saves normally. If the document is still absent, it retries once with `_mapping_safe(doc)`, which replaces every nested `raw_log` (top level, `alerts[].event.raw_log`, related events) with:

- `raw_log`: only top-level scalar fields plus scalar `metadata` (still searchable),
- `raw_log_json`: the complete, redacted raw event as a JSON string,
- `raw_log_format: "json_string"`.

A dynamic template (`cloudloom_raw_log_json`) is added once per index, non-destructively, so `raw_log_json` is stored but not indexed. Documents that index cleanly are unchanged. Reconciliation recovery decodes `raw_log_json` automatically.

## 5. Catalogue ⇄ OpenSearch consistency

### 5.1 Root cause of the historical 124 vs 125 mismatch

Before this change, three code paths could leave a document in OpenSearch with no catalogue row:

| Path | Old behaviour | Fix |
|---|---|---|
| Event stored, then incident write failed (the original `mapper_parsing_exception` timestamp bug) | Bridge returned `ok:false`; CloudLoom skipped the event. A synthetic retry generates *new* IDs, so the orphan was permanent | Bridge reports `event_persisted`/`verdict_status`; CloudLoom catalogues the event with `metadata.guardian.warning` and counts it in `persisted_with_warnings` |
| A later 40-event chunk (or the second source) failed | `_analyze` raised, discarding verdicts for chunks already stored | Per-chunk handling: successful verdicts are kept, and the failed chunk is reported per event. 502 only if nothing was processed |
| `DELETE /api/events` (Export Centre reset) | Cleared SQLite only, silently | Response/UI now state `opensearch: retained`; reconciliation shows the gap and Re-catalogue restores it |

Verified live: 545 events across 15+ ingestions → catalogue 545 = OpenSearch 545, 0 IDs missing on either side, per source. An orphan created deliberately (5 events sent straight to the bridge) was detected (535 vs 540) and recovered (540 = 540).

### 5.2 Reconciliation API

- `GET /api/reconciliation` reads each bridge's `/inventory` and the catalogue IDs, then returns per-source counts and the missing IDs on each side (samples of 25). Legacy `origin=cloudloom` demo rows are reported separately as `local_only_events`.
- `POST /api/reconciliation/recover` (holds the ingestion lock) fetches orphan documents in batches of 200 and validates that `raw_log.metadata.origin` and `eventID` match the ID's namespace. Mismatches are left untouched and reported as `unrecoverable`. It then re-redacts and inserts with `INSERT OR IGNORE` under the original `dataset_id`. Existing datasets get `accepted += n`; unknown ones are created with `recovered: true`. It never deletes or updates existing rows.

"Not in OpenSearch" entries cannot be recreated automatically, because re-running correlation out of order would change verdicts. They usually mean the OpenSearch volume was recreated.

## 6. Scheduler

`POST /api/ingestion/control` starts a daemon thread in the API process that calls `perform_ingest` every `interval_seconds` (60–86,400), measured from the end of one cycle to the start of the next.

| Action | Effect |
|---|---|
| `start` | 409 if a job thread is alive; validates source configuration and request fields (invalid scenario/interval → 422); runs the first cycle immediately |
| `pause` / `resume` | Toggle cycles without losing the interval clock |
| `stop` | State becomes `stopping` until the thread exits, then `stopped`. A race that could leave `stopping` forever is resolved on the next status read |

Status fields are `state`, `mode`, `interval_seconds`, `runs`, `last_run`, `next_run`, `last_result`, `last_error`. Duplicate prevention relies on the shared `INGEST_LOCK` (an overlapping cycle records a 409 in `last_error` and skips), S3 ETag checkpoints and `origin:eventID` deduplication. The scheduler is not persisted, so it restarts as `stopped`.

## 7. Exports

`standalone/exporting.py` renders `(event, status, reason)` rows:

- **JSONL** — the exact catalogued payloads, compact separators. Dataset JSONL is byte-identical to what the manifest's SHA-256 covers.
- **JSON** — the same payloads as a pretty-printed array.
- **CSV** — 17 flattened columns, with formula-injection protection.

`GET /api/export` accepts `origin=synthetic|real_aws|cloudloom|all`, so real and synthetic data can be delivered separately. S3 publishing (`/publish`) always uploads JSONL plus manifest with SSE-AES256 and 15-minute presigned URLs, only when `ALLOW_S3_PUBLISH=true`, and refuses to write into the CloudTrail bucket without a separate prefix.

## 8. Security controls summary

- Real AWS: read-only list/get of one prefix; object size ≤ 12 MiB; ≤ 500 events per run; required CloudTrail fields validated; `..` rejected in the prefix.
- Secrets: random tokens generated by `scripts/setup.ps1` into the git-ignored `.env`; redaction of sensitive keys and of AKIA/ASIA keys, tokens and passwords in error text.
- Bridges reject wrong tokens (401) and cross-source events or document reads (400).
- No AWS resource creation, no attack execution, no deletion endpoints for OpenSearch.

## 9. Verification performed (2026-11-30)

| Area | Result |
|---|---|
| Unit/regression tests | 41/41 (`python -m pytest`, also `unittest discover`) |
| Live API ingestion | synthetic (AWS ×3 scenarios, Azure ×3, GCP ×2), real CloudTrail S3, both. After the bridge fix, 0 failed events |
| Mapping fallback | 22 `PutBucketPolicy` events stored via `raw_log_json`; template present |
| Isolation | 0 provenance mismatches in `events`/`incidents`; 0 catalogue violations; cross-source 400; unauthenticated 401 |
| Scheduler (live) | real mode two cycles 60 s apart with 0 duplicates; synthetic mode; pause/resume/stop; duplicate start 409; invalid scenario 422 |
| Exports (live) | JSONL/JSON/CSV identical counts and order; per-origin filters; manifest SHA-256 match |
| Browser E2E (headless Chrome) | 65/65 checks across all 13 pages, all ingestion modes, scheduler UI, downloads, theme, deep links |

## 10. Legacy paths

- `integration/publish.py` (SynthoSec dataset → Kafka) and [LOCAL_INTEGRATION.md](LOCAL_INTEGRATION.md) describe the earlier Kafka-based prototype. The Compose stack does not use Kafka.
- `POST /api/generate` produces local demo events (`origin=cloudloom`) that are never sent to CloudGuardian.

## 11. Extending

- **New synthetic scenario:** add it to SynthoSec, add the literal to `Scenario` in `standalone/unified.py` and to the provider map in `LogStudio.tsx`/`CloudSources.tsx`.
- **New source:** add an origin value, a dedicated bridge service with its own `GUARDIAN_SOURCE`, extend `GUARDIAN_ORIGINS`, `_analyze` server map and `normalize()` provenance check. Never reuse an existing bridge.
- **Production hardening:** add authentication/TLS in front of the UI, enable OpenSearch security, move the scheduler to a durable queue, and replace polling with S3 event notifications → SQS.
