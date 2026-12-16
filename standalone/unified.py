"""CloudLoom unified ingestion: SynthoSec -> CloudGuardian and approved CloudTrail S3 -> CloudGuardian.

Only the server's configured S3 location can be labeled REAL_AWS. No AWS
credentials, resource creation or automatic security tests are performed here.
"""
from __future__ import annotations
import contextvars
import gzip
import hashlib
import io
import json
import logging
import os
import re
import threading
import uuid
from datetime import datetime, timezone
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .exporting import ExportFormat, render
from .server import connect
from . import accounts

logger = logging.getLogger("cloudloom.unified")
_CORRELATION_ID: contextvars.ContextVar[str] = contextvars.ContextVar("correlation_id", default="")
router = APIRouter(prefix="/api", tags=["Unified Ingestion"])
INGEST_LOCK = threading.Lock()
MAX_BYTES = 12 * 1024 * 1024
MAX_REAL_EVENTS = 500
SENSITIVE_KEYS = {"password", "secretaccesskey", "sessiontoken", "authorization",
                  "accesskeyid", "secretkey", "privatekey", "clientsecret"}
MODES = ("synthetic", "real", "both")
_SECRET_RE = re.compile(
    r"(AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|(?:secret|token|password|api[_-]?key|authorization)\s*[:=]\s*\S+)",
    re.IGNORECASE,
)


def _redact_text(text: object) -> str:
    return _SECRET_RE.sub("[REDACTED]", str(text))[:500]


def _diagnostic_detail(
    message: str,
    *,
    service: str,
    stage: str,
    status_code: int,
    exception_type: str,
    correlation_id: str,
    upstream_detail: str = "",
    processed_count: int = 0,
    failed_count: int = 0,
) -> dict:
    return {
        "message": message,
        "service": service,
        "stage": stage,
        "status_code": status_code,
        "upstream_detail": _redact_text(upstream_detail) if upstream_detail else None,
        "exception_type": exception_type,
        "correlation_id": correlation_id,
        "processed_count": processed_count,
        "failed_count": failed_count,
    }


Scenario = Literal["privilege_escalation", "data_exposure", "defense_evasion",
                   "secret_harvesting", "resource_destruction",
                   "persistence_key", "firewall_breach"]


class IngestRequest(BaseModel):
    mode: Literal["synthetic", "real", "both"] = "synthetic"
    provider: Literal["aws", "azure", "gcp"] = "aws"
    scenario: Scenario = "privilege_escalation"
    count: int = Field(20, ge=5, le=200)
    max_objects: int = Field(10, ge=1, le=25)


def _utc(ts: object) -> str:
    if not ts:
        return datetime.now(timezone.utc).isoformat()
    try:
        date = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        if date.tzinfo is None:
            date = date.replace(tzinfo=timezone.utc)
        return date.astimezone(timezone.utc).isoformat()
    except (ValueError, TypeError, OverflowError):
        raise ValueError("Invalid event timestamp")


def _redact(value):
    if isinstance(value, dict):
        return {k: ("[REDACTED]" if k.lower().replace("_", "") in SENSITIVE_KEYS
                    else _redact(v)) for k, v in value.items()}
    if isinstance(value, list):
        return [_redact(x) for x in value]
    return value


def normalize(event: dict, origin: str, dataset: str, provider: str = "aws") -> dict:
    if not isinstance(event, dict) or not event:
        raise ValueError("Event must be a non-empty JSON object")
    if origin not in ("synthetic", "real_aws"):
        raise ValueError("Unrecognized telemetry provenance")
    safe = _redact(event)
    source_event_id = safe.get("eventID") or safe.get("id") or safe.get("insertId")
    if not source_event_id:
        source_event_id = hashlib.sha256(json.dumps(safe, sort_keys=True, default=str).encode()).hexdigest()
    identity = safe.get("userIdentity")
    if not isinstance(identity, dict):
        identity = {"type": "Unknown", "userName": str(safe.get("username") or safe.get("caller") or "Unknown")}
    existing = safe.get("metadata") if isinstance(safe.get("metadata"), dict) else {}
    safe.update({
        "eventID": str(source_event_id),
        "eventTime": _utc(safe.get("eventTime") or safe.get("timestamp") or safe.get("time") or safe.get("receiveTimestamp")),
        "eventName": str(safe.get("eventName") or safe.get("action") or safe.get("operationName") or safe.get("protoPayload", {}).get("methodName") or "Unknown"),
        "eventSource": str(safe.get("eventSource") or safe.get("source") or provider),
        "userIdentity": identity,
        "provider": provider.upper(),
        "metadata": {**existing, "origin": origin, "synthetic": origin == "synthetic",
                     "dataset_id": dataset, "ingested_at": datetime.now(timezone.utc).isoformat(),
                     "source_project": "SynthoSec" if origin == "synthetic" else "AWS CloudTrail S3"},
    })
    return safe


def _configured() -> dict:
    aws = accounts.aws_config() if accounts.enabled() else None
    return {
        "synthetic": bool(os.getenv("SYNTHOSEC_URL")),
        "real": bool(aws) if accounts.enabled() else (os.getenv("ENABLE_REAL_AWS", "").lower() == "true" and
                bool(os.getenv("AWS_CLOUDTRAIL_BUCKET")) and bool(os.getenv("AWS_CLOUDTRAIL_PREFIX"))),
        "guardian": bool(os.getenv("GUARDIAN_SYNTH_URL")) and
                    bool(os.getenv("GUARDIAN_REAL_URL")) and len(os.getenv("BRIDGE_TOKEN", "")) >= 32,
    }


def _fetch_synthetic(request: IngestRequest) -> list[dict]:
    correlation_id = _CORRELATION_ID.get() or uuid.uuid4().hex[:12]
    url = os.getenv("SYNTHOSEC_URL", "").rstrip("/")
    if not url:
        raise HTTPException(503, "SynthoSec is not configured")
    try:
        headers = {"X-API-KEY": os.getenv("SYNTHOSEC_API_KEY", "")}
        if correlation_id:
            headers["X-Correlation-ID"] = correlation_id
        with httpx.Client(timeout=60) as client:
            result = client.post(f"{url}/api/generate/cloud", json={
                "provider": request.provider, "scenario_type": request.scenario, "count": request.count
            }, headers=headers)
            result.raise_for_status()
        logs = result.json()["logs"]
        if not isinstance(logs, list) or len(logs) != request.count:
            raise ValueError("SynthoSec returned an invalid event count")
        return logs
    except httpx.HTTPStatusError as exc:
        logger.exception("SynthoSec generation HTTP error correlation_id=%s", correlation_id)
        upstream = _redact_text(exc.response.text) if exc.response is not None else ""
        code = exc.response.status_code if exc.response is not None else 502
        raise HTTPException(
            502,
            detail=_diagnostic_detail(
                f"SynthoSec generation failed with HTTP {code}",
                service="synthosec",
                stage="synthetic_generation",
                status_code=code,
                upstream_detail=upstream,
                exception_type=type(exc).__name__,
                correlation_id=correlation_id,
            ),
        ) from exc
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        logger.exception("SynthoSec generation failed correlation_id=%s", correlation_id)
        raise HTTPException(
            502,
            detail=_diagnostic_detail(
                f"SynthoSec generation failed: {type(exc).__name__}",
                service="synthosec",
                stage="synthetic_generation",
                status_code=502,
                upstream_detail=str(exc),
                exception_type=type(exc).__name__,
                correlation_id=correlation_id,
            ),
        ) from exc


def _decode_cloudtrail(blob: bytes, key: str) -> list[dict]:
    if len(blob) > MAX_BYTES:
        raise ValueError("Compressed CloudTrail object exceeds configured size cap")
    if key.endswith(".gz"):
        with gzip.GzipFile(fileobj=io.BytesIO(blob)) as stream:
            blob = stream.read(MAX_BYTES + 1)
    if len(blob) > MAX_BYTES:
        raise ValueError("Decompressed CloudTrail object exceeds configured size cap")
    content = blob.decode("utf-8")
    if key.endswith((".jsonl", ".ndjson")):
        records = [json.loads(row) for row in content.splitlines() if row.strip()]
    else:
        data = json.loads(content)
        records = data.get("Records") if isinstance(data, dict) else None
    if not isinstance(records, list) or any(not isinstance(e, dict) for e in records):
        raise ValueError("Expected CloudTrail JSON with a Records array")
    for record in records:
        if not all(field in record for field in ("eventID", "eventTime", "eventSource", "eventName", "userIdentity")):
            raise ValueError("CloudTrail record is missing required audit fields")
    return records


def _read_real(max_objects: int, db_conn) -> tuple[list[dict], list[tuple[str, str]], list[str], bool]:
    """Read a bounded batch; the fourth value signals pending work, not failure.

    Complete objects are checkpointed only after their events are stored.
    Oversized objects are resumed using the existing catalogue event IDs.
    """
    if not _configured()["real"]:
        raise HTTPException(409, "Real AWS collection is disabled. Configure ENABLE_REAL_AWS, AWS_CLOUDTRAIL_BUCKET and AWS_CLOUDTRAIL_PREFIX.")
    import boto3
    from botocore.exceptions import BotoCoreError, ClientError
    config = accounts.aws_config() if accounts.enabled() else None
    if accounts.enabled() and not config:
        raise HTTPException(409, "Connect your own AWS account first")
    bucket = config["bucket"] if config else os.environ["AWS_CLOUDTRAIL_BUCKET"]
    prefix = (config["prefix"] if config else os.environ["AWS_CLOUDTRAIL_PREFIX"]).strip("/")
    if not prefix or ".." in prefix.split("/"):
        raise HTTPException(400, "Invalid CloudTrail S3 prefix")
    prefix += "/"
    owner_params = {"ExpectedBucketOwner": config["role"].split(":")[4]} if config else {}
    def checkpoint_key(key):
        return f"{bucket}/{key}" if config else key
    events: list[dict] = []
    checkpoints: list[tuple[str, str]] = []
    errors: list[str] = []
    found = 0
    stage = "aws_client_initialization"
    try:
        s3 = accounts.aws_client(config) if config else boto3.client("s3", region_name=os.getenv("AWS_REGION", "ap-south-1"))
        stage = "cloudtrail_collection"
        paginator = s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=bucket, Prefix=prefix, PaginationConfig={"PageSize": 100}, **owner_params):
            for item in page.get("Contents", []):
                key = item["Key"]
                if not key.endswith((".json.gz", ".json", ".jsonl", ".ndjson")):
                    continue
                etag = str(item.get("ETag", "")).strip('"')
                if db_conn.execute("SELECT 1 FROM s3_checkpoints WHERE object_key=? AND etag=?", (checkpoint_key(key), etag)).fetchone():
                    continue
                if found >= max_objects:
                    return events, checkpoints, errors, True
                found += 1
                try:
                    if item.get("Size", 0) > MAX_BYTES:
                        raise ValueError("S3 object too large")
                    payload = s3.get_object(Bucket=bucket, Key=key, **owner_params)["Body"].read(MAX_BYTES + 1)
                    rows = _decode_cloudtrail(payload, key)
                    if len(rows) > MAX_REAL_EVENTS:
                        # A single large file must not block every subsequent
                        # run. Only unseen IDs need processing on retry; keep
                        # the whole-object checkpoint unset until the last
                        # incomplete slice is successfully stored.
                        pending = []
                        for row in rows:
                            event_id = normalize(row, "real_aws", "")["eventID"]
                            if not db_conn.execute("SELECT 1 FROM events WHERE id=?",
                                                   ("real_aws:" + event_id,)).fetchone():
                                pending.append(row)
                        rows = pending
                    if len(events) + len(rows) > MAX_REAL_EVENTS:
                        if not events:
                            events.extend(rows[:MAX_REAL_EVENTS])
                        return events, checkpoints, errors, True
                    events.extend(rows)
                    checkpoints.append((checkpoint_key(key), etag))
                except (ValueError, UnicodeError, json.JSONDecodeError, ClientError, OSError) as exc:
                    errors.append(f"Skipped {key.split('/')[-1]}: {type(exc).__name__}")
    except (BotoCoreError, ClientError) as exc:
        logger.exception("CloudTrail S3 collection failed")
        raise HTTPException(
            502,
            detail=_diagnostic_detail(
                f"CloudTrail S3 collection failed: {type(exc).__name__}",
                service="aws_s3",
                stage=stage,
                status_code=502,
                upstream_detail=str(exc),
                exception_type=type(exc).__name__,
                correlation_id=_CORRELATION_ID.get() or "s3-read",
            ),
        ) from exc
    return events, checkpoints, errors, False


def _extract_upstream_detail(response: httpx.Response | None) -> tuple[str, str]:
    if response is None:
        return "", "analyze"
    try:
        payload = response.json()
        detail = payload.get("detail", payload)
        if isinstance(detail, dict):
            msg = detail.get("upstream_detail") or detail.get("message") or json.dumps(detail)
            stage = str(detail.get("stage") or "analyze")
            return _redact_text(msg), stage
        return _redact_text(detail), "analyze"
    except Exception:
        return _redact_text(response.text), "analyze"


def _bridge_failure(exc: Exception, origin: str, correlation_id: str) -> dict:
    """Build a structured diagnostic for one failed CloudGuardian bridge call."""
    if isinstance(exc, httpx.HTTPStatusError):
        upstream_detail, stage = _extract_upstream_detail(exc.response)
        status_code = exc.response.status_code if exc.response is not None else 502
        message = f"CloudGuardian ({origin}) failed with HTTP {status_code}: {upstream_detail or type(exc).__name__}"
    else:
        upstream_detail, stage, status_code = _redact_text(exc), "analyze", 502
        message = f"CloudGuardian processing failed: {type(exc).__name__}"
    return {"message": message, "service": f"cloudguardian:{origin}", "stage": stage,
            "status_code": status_code, "upstream_detail": upstream_detail,
            "exception_type": type(exc).__name__, "correlation_id": correlation_id}


def _analyze(events: list[dict]) -> list[dict]:
    """Route each event solely to the corresponding CloudGuardian process.

    A failed chunk no longer discards verdicts for chunks CloudGuardian has
    already persisted to OpenSearch: those events are returned so CloudLoom
    can catalogue them, and the failed chunk is reported per event. The call
    only raises when no event at all was processed.
    """
    if not events:
        return []
    correlation_id = _CORRELATION_ID.get() or uuid.uuid4().hex[:12]
    servers = {
        "synthetic": os.getenv("GUARDIAN_SYNTH_URL", "").rstrip("/"),
        "real_aws": os.getenv("GUARDIAN_REAL_URL", "").rstrip("/"),
    }
    secret = os.getenv("BRIDGE_TOKEN", "")
    if len(secret) < 32:
        raise HTTPException(503, "CloudGuardian bridge is not configured securely")
    results: list[dict | None] = [None] * len(events)
    processed_so_far = 0
    first_failure: dict | None = None
    with httpx.Client(timeout=180) as client:
        for origin, endpoint in servers.items():
            selected = [(i, event) for i, event in enumerate(events)
                        if event.get("metadata", {}).get("origin") == origin]
            if not selected:
                continue
            if not endpoint:
                raise HTTPException(503, "CloudGuardian source bridge is not configured")
            headers = {"X-Bridge-Token": secret}
            if accounts.enabled():
                headers["X-Workspace"] = accounts.user_id()
            if correlation_id:
                headers["X-Correlation-ID"] = correlation_id
            failure: dict | None = None
            for offset in range(0, len(selected), 40):
                chunk = selected[offset:offset + 40]
                if failure is None:
                    try:
                        response = client.post(
                            f"{endpoint}/analyze",
                            json={"events": [event for _, event in chunk]},
                            headers=headers,
                        )
                        response.raise_for_status()
                        verdicts = response.json()["results"]
                        if len(verdicts) != len(chunk):
                            raise ValueError("CloudGuardian result length mismatch")
                        for (index, _), verdict in zip(chunk, verdicts):
                            results[index] = verdict
                            if verdict.get("ok", True) and verdict.get("status") != "error":
                                processed_so_far += 1
                        continue
                    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
                        logger.exception("CloudGuardian chunk failed correlation_id=%s origin=%s",
                                         correlation_id, origin)
                        failure = _bridge_failure(exc, origin, correlation_id)
                        first_failure = first_failure or failure
                # Failed chunk, or remaining chunks of a source after a failure.
                for index, _ in chunk:
                    results[index] = {"ok": False, "status": "error", "stage": failure["stage"],
                                      "reason": failure["message"], "incident_id": None,
                                      "risk_score": 0, "event_persisted": False}
    if processed_so_far == 0 and first_failure is not None and             not any(r and r.get("event_persisted") for r in results):
        raise HTTPException(502, detail={**first_failure, "processed_count": 0,
                                         "failed_count": len(events)})
    if any(result is None for result in results):
        raise HTTPException(502, detail=_diagnostic_detail(
            "Missing CloudGuardian analysis verdict", service="cloudguardian", stage="analyze",
            status_code=502, exception_type="ValueError", correlation_id=correlation_id,
            processed_count=processed_so_far, failed_count=len(events) - processed_so_far))
    return results  # type: ignore[return-value]


def perform_ingest(request: IngestRequest) -> dict:
    if not INGEST_LOCK.acquire(blocking=False):
        raise HTTPException(409, "Another ingestion job is running")
    correlation_id = uuid.uuid4().hex[:12]
    token = _CORRELATION_ID.set(correlation_id)
    try:
        available = _configured()
        if request.mode in ("real", "both") and not available["real"]:
            raise HTTPException(409, "Real AWS source is not configured or enabled")
        if request.mode in ("synthetic", "both") and not available["synthetic"]:
            raise HTTPException(409, "SynthoSec source is unavailable")
        if not available["guardian"]:
            raise HTTPException(409, "CloudGuardian bridge configuration missing")
        dataset = "cl-" + uuid.uuid4().hex[:12]
        synthetic = _fetch_synthetic(request) if request.mode in ("synthetic", "both") else []
        with connect() as conn:
            real, checkpoints, errors, batch_limit_reached = (
                _read_real(request.max_objects, conn) if request.mode in ("real", "both")
                else ([], [], [], False)
            )
            normalized = [normalize(x, "synthetic", dataset, request.provider) for x in synthetic]
            normalized += [normalize(x, "real_aws", dataset, "aws") for x in real]
            if not normalized:
                for key, etag in checkpoints:
                    conn.execute("INSERT OR REPLACE INTO s3_checkpoints VALUES(?,?)", (key, etag))
                return {"dataset_id": None, "count": 0, "failed_count": 0, "duplicates": 0, "errors": errors,
                        "batch_limit_reached": batch_limit_reached,
                        "synthetic_received": 0, "real_received": 0,
                        "correlation_id": correlation_id,
                        "message": "No new records in this batch" if batch_limit_reached else "No new CloudTrail records found"}
            # Deduplicate before CloudGuardian's stateful correlation engine.
            # The source-native eventID remains intact in the exported JSONL.
            accepted = []
            seen = set()
            for event in normalized:
                item_id = event["metadata"]["origin"] + ":" + event["eventID"]
                if item_id in seen:
                    continue
                seen.add(item_id)
                if not conn.execute("SELECT 1 FROM events WHERE id=?", (item_id,)).fetchone():
                    accepted.append(event)
            if not accepted:
                for key, etag in checkpoints:
                    conn.execute("INSERT OR REPLACE INTO s3_checkpoints VALUES(?,?)", (key, etag))
                return {"dataset_id": None, "count": 0, "failed_count": 0, "duplicates": len(normalized),
                        "errors": errors, "correlation_id": correlation_id,
                        "batch_limit_reached": batch_limit_reached,
                        "synthetic_received": len(synthetic),
                        "real_received": len(real), "message": "All events already processed"}
            results = _analyze(accepted)
            inserted = 0
            failed_count = 0
            failed_real = False
            persisted_with_warnings = 0
            for event, verdict in zip(accepted, results):
                failed = verdict.get("ok") is False or verdict.get("status") == "error"
                if failed and verdict.get("event_persisted") and \
                        verdict.get("verdict_status") in ("review", "informational"):
                    # CloudGuardian stored the event document but a later step
                    # (e.g. the incident write) failed. Catalogue it so SQLite
                    # and OpenSearch stay consistent, and surface the warning.
                    persisted_with_warnings += 1
                    warning = (f"{verdict.get('stage', 'analyze')}: "
                               f"{_redact_text(verdict.get('reason', 'CloudGuardian error'))}")
                    errors.append(f"Stored {event['eventID']} with warning ({warning})")
                    event["metadata"]["guardian"] = {"incident_id": verdict.get("incident_id"),
                                                      "risk_score": verdict.get("risk_score", 0),
                                                      "status": verdict["verdict_status"],
                                                      "warning": warning}
                    verdict = {**verdict, "status": verdict["verdict_status"],
                               "reason": f"Persisted by CloudGuardian with warning: {warning}"}
                elif failed:
                    failed_count += 1
                    if event["metadata"]["origin"] == "real_aws":
                        failed_real = True
                    errors.append(
                        f"Skipped {event['eventID']} ({verdict.get('stage', 'analyze')}): "
                        f"{_redact_text(verdict.get('reason', 'CloudGuardian error'))}"
                    )
                    continue
                else:
                    event["metadata"]["guardian"] = {"incident_id": verdict.get("incident_id"),
                                                      "risk_score": verdict.get("risk_score", 0),
                                                      "status": verdict.get("status")}
                status = verdict.get("status", "informational")
                if status not in ("review", "informational"):
                    failed_count += 1
                    if event["metadata"]["origin"] == "real_aws":
                        failed_real = True
                    errors.append(f"Skipped {event['eventID']}: Invalid CloudGuardian verdict '{status}'")
                    continue
                cur = conn.execute(
                    "INSERT OR IGNORE INTO events(id,dataset,status,reason,payload) VALUES(?,?,?,?,?)",
                    (event["metadata"]["origin"] + ":" + event["eventID"], dataset, status, str(verdict.get("reason", "Analyzed by CloudGuardian")),
                     json.dumps(event, ensure_ascii=False, default=str)))
                inserted += cur.rowcount
            if inserted == 0 and failed_count > 0:
                raise HTTPException(
                    502,
                    detail=_diagnostic_detail(
                        f"All {failed_count} events failed CloudGuardian analysis",
                        service="cloudguardian",
                        stage="analyze",
                        status_code=502,
                        upstream_detail=errors[-1] if errors else "No events succeeded",
                        exception_type="BatchAnalysisError",
                        correlation_id=correlation_id,
                        processed_count=0,
                        failed_count=failed_count,
                    ),
                )
            if not failed_real:
                for key, etag in checkpoints:
                    conn.execute("INSERT OR REPLACE INTO s3_checkpoints VALUES(?,?)", (key, etag))
            conn.execute("INSERT INTO datasets(dataset_id,mode,created_at,requested,accepted,details) VALUES(?,?,?,?,?,?)",
                         (dataset, request.mode, datetime.now(timezone.utc).isoformat(),
                          len(normalized), inserted, json.dumps({"errors": errors, "source": request.provider,
                                                                 "scenario": request.scenario,
                                                                 "failed_count": failed_count,
                                                                 "batch_limit_reached": batch_limit_reached,
                                                                 "persisted_with_warnings": persisted_with_warnings,
                                                                 "correlation_id": correlation_id})))
        return {"dataset_id": dataset, "count": inserted, "failed_count": failed_count,
                "persisted_with_warnings": persisted_with_warnings,
                "batch_limit_reached": batch_limit_reached,
                "duplicates": len(normalized) - inserted - failed_count, "errors": errors,
                "correlation_id": correlation_id,
                "synthetic_received": len(synthetic), "real_received": len(real)}
    finally:
        _CORRELATION_ID.reset(token)
        INGEST_LOCK.release()


@router.get("/sources/status")
def sources_status():
    flags = _configured()
    config = accounts.aws_config() if accounts.enabled() else None
    return {"synthetic": {"configured": flags["synthetic"], "provider": "SynthoSec"},
            "real": {"configured": flags["real"], "bucket": (config["bucket"] if config else os.getenv("AWS_CLOUDTRAIL_BUCKET", "")) if flags["real"] else None,
                     "prefix": (config["prefix"] if config else os.getenv("AWS_CLOUDTRAIL_PREFIX", "").strip("/")) if flags["real"] else None},
            "guardian": {"configured": flags["guardian"]}}


@router.post("/ingest")
def ingest(req: IngestRequest):
    return perform_ingest(req)


@router.get("/datasets")
def list_datasets():
    with connect() as conn:
        rows = conn.execute("SELECT dataset_id,mode,created_at,requested,accepted,details FROM datasets ORDER BY created_at DESC LIMIT 200").fetchall()
    return [{"dataset_id": i, "mode": m, "created_at": t, "requested": q, "count": n,
             **json.loads(d)} for i, m, t, q, n, d in rows]


def _dataset(dataset_id: str):
    with connect() as conn:
        row = conn.execute("SELECT mode,created_at,details FROM datasets WHERE dataset_id=?", (dataset_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Dataset not found")
        events = [json.loads(x[0]) for x in conn.execute("SELECT payload FROM events WHERE dataset=? ORDER BY rowid", (dataset_id,))]
    return row, events


@router.get("/datasets/{dataset_id}/manifest")
def manifest(dataset_id: str):
    (mode, created, details), events = _dataset(dataset_id)
    raw = "".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n" for x in events).encode("utf-8")
    times = sorted(x["eventTime"] for x in events)
    return {"dataset_id": dataset_id, "mode": mode, "created_at": created,
            "schema_version": "cloudloom-1.0", "event_count": len(events),
            "origins": sorted({x["metadata"]["origin"] for x in events}),
            "time_range": {"start": times[0] if times else None, "end": times[-1] if times else None},
            "sha256": hashlib.sha256(raw).hexdigest(), "details": json.loads(details)}


@router.get("/datasets/{dataset_id}/download")
def dataset_download(dataset_id: str, format: ExportFormat = "jsonl"):
    """JSONL (default; matches the manifest SHA-256), JSON array or CSV."""
    if format == "jsonl":
        (_, _, _), events = _dataset(dataset_id)
        data = "".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n" for x in events)
        return Response(content=data, media_type="application/x-ndjson",
                        headers={"Content-Disposition": f'attachment; filename="{dataset_id}.jsonl"'})
    _dataset(dataset_id)  # 404 for unknown datasets
    with connect() as conn:
        rows = conn.execute("SELECT payload, status, reason FROM events WHERE dataset=? ORDER BY rowid",
                            (dataset_id,)).fetchall()
    return render(((json.loads(p), st, r) for p, st, r in rows), format, dataset_id)


@router.post("/datasets/{dataset_id}/publish")
def publish(dataset_id: str):
    if accounts.enabled():
        raise HTTPException(409, "Workspace S3 publishing is not enabled; download or use the personal connector")
    if os.getenv("ALLOW_S3_PUBLISH", "").lower() != "true" or not os.getenv("AWS_EXPORT_BUCKET"):
        raise HTTPException(409, "S3 publication is disabled")
    import boto3
    from botocore.exceptions import ClientError, BotoCoreError
    (mode, _, _), events = _dataset(dataset_id)
    if not events:
        raise HTTPException(409, "Empty dataset cannot be published")
    if os.getenv("AWS_EXPORT_BUCKET") == os.getenv("AWS_CLOUDTRAIL_BUCKET") and not os.getenv("AWS_EXPORT_PREFIX"):
        raise HTTPException(409, "Use a separate export prefix")
    prefix = os.getenv("AWS_EXPORT_PREFIX", "exports/cloudloom").strip("/")
    s3 = boto3.client("s3", region_name=os.getenv("AWS_REGION", "ap-south-1"))
    bucket = os.environ["AWS_EXPORT_BUCKET"]
    key = f"{prefix}/{dataset_id}.jsonl"
    payload = dataset_download(dataset_id, "jsonl").body
    try:
        s3.put_object(Bucket=bucket, Key=key, Body=payload, ServerSideEncryption="AES256",
                      ContentType="application/x-ndjson")
        manifest_key = f"{prefix}/{dataset_id}.manifest.json"
        summary = manifest(dataset_id)
        s3.put_object(Bucket=bucket, Key=manifest_key,
                      Body=json.dumps(summary, indent=2).encode("utf-8"),
                      ServerSideEncryption="AES256", ContentType="application/json")
        url = s3.generate_presigned_url("get_object", Params={"Bucket": bucket, "Key": key},
                                       ExpiresIn=900)
        manifest_url = s3.generate_presigned_url("get_object",
                                                 Params={"Bucket": bucket, "Key": manifest_key},
                                                 ExpiresIn=900)
    except (ClientError, BotoCoreError) as exc:
        raise HTTPException(502, f"S3 export failed: {type(exc).__name__}") from exc
    return {"dataset_id": dataset_id, "origin_mode": mode,
            "object_key": key, "manifest_key": manifest_key,
            "download_url": url, "manifest_url": manifest_url, "expires_in": 900}


@router.get("/incidents")
def incidents():
    """CloudGuardian incident decisions, never inferred from simple access denial."""
    with connect() as conn:
        rows = conn.execute("SELECT payload FROM events ORDER BY rowid DESC LIMIT 10000").fetchall()
    found = {}
    for (payload,) in rows:
        event = json.loads(payload)
        meta = event.get("metadata", {})
        result = meta.get("guardian") or {}
        ident = result.get("incident_id")
        if ident and ident not in found:
            found[ident] = {
                "incident_id": ident, "eventID": event.get("eventID", ""),
                "eventName": event.get("eventName", ""),
                "eventTime": event.get("eventTime", ""),
                "origin": meta.get("origin", "unknown"),
                "dataset_id": meta.get("dataset_id", ""),
                "risk_score": result.get("risk_score", 0),
            }
        if len(found) >= 500:
            break
    return list(found.values())


# ---------------------------------------------------------------------------
# SQLite catalogue <-> CloudGuardian OpenSearch reconciliation.
# Read-only by default. Recovery only ADDS catalogue rows for documents that
# CloudGuardian already persisted; nothing is ever deleted from either store.
# ---------------------------------------------------------------------------
GUARDIAN_ORIGINS = ("synthetic", "real_aws")


def _guardian_endpoints() -> tuple[dict[str, str], dict[str, str]]:
    secret = os.getenv("BRIDGE_TOKEN", "")
    if len(secret) < 32:
        raise HTTPException(503, "CloudGuardian bridge is not configured securely")
    servers = {"synthetic": os.getenv("GUARDIAN_SYNTH_URL", "").rstrip("/"),
               "real_aws": os.getenv("GUARDIAN_REAL_URL", "").rstrip("/")}
    if not all(servers.values()):
        raise HTTPException(503, "CloudGuardian source bridge is not configured")
    headers = {"X-Bridge-Token": secret}
    if accounts.enabled():
        headers["X-Workspace"] = accounts.user_id()
    return servers, headers


def _catalogue_ids(conn) -> tuple[dict[str, set[str]], int]:
    found: dict[str, set[str]] = {origin: set() for origin in GUARDIAN_ORIGINS}
    local_only = 0
    for (ident,) in conn.execute("SELECT id FROM events"):
        origin = ident.split(":", 1)[0] if ":" in ident else ""
        if origin in found:
            found[origin].add(ident)
        else:
            local_only += 1  # legacy /api/generate rows are never sent to CloudGuardian
    return found, local_only


def _reconcile(client: httpx.Client) -> dict:
    servers, headers = _guardian_endpoints()
    with connect() as conn:
        catalogue, local_only = _catalogue_ids(conn)
    report = {"sources": {}, "local_only_events": local_only}
    for origin in GUARDIAN_ORIGINS:
        try:
            response = client.get(f"{servers[origin]}/inventory", headers=headers)
            response.raise_for_status()
            stored = set(response.json()["ids"])
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            raise HTTPException(502, detail=_diagnostic_detail(
                f"CloudGuardian ({origin}) inventory failed: {type(exc).__name__}",
                service=f"cloudguardian:{origin}", stage="inventory", status_code=502,
                upstream_detail=str(exc), exception_type=type(exc).__name__,
                correlation_id="reconciliation")) from exc
        report["sources"][origin] = {
            "catalogue": len(catalogue[origin]), "opensearch": len(stored),
            "missing_from_catalogue": sorted(stored - catalogue[origin]),
            "missing_from_opensearch": sorted(catalogue[origin] - stored),
        }
    return report


def _summarise(report: dict, sample: int = 25) -> dict:
    sources = {}
    for origin, item in report["sources"].items():
        sources[origin] = {
            "catalogue": item["catalogue"], "opensearch": item["opensearch"],
            "missing_from_catalogue": len(item["missing_from_catalogue"]),
            "missing_from_opensearch": len(item["missing_from_opensearch"]),
            "missing_from_catalogue_sample": item["missing_from_catalogue"][:sample],
            "missing_from_opensearch_sample": item["missing_from_opensearch"][:sample],
        }
    consistent = all(x["missing_from_catalogue"] == 0 and x["missing_from_opensearch"] == 0
                     for x in sources.values())
    return {"consistent": consistent, "checked_at": datetime.now(timezone.utc).isoformat(),
            "catalogue_total": sum(x["catalogue"] for x in sources.values()) + report["local_only_events"],
            "opensearch_total": sum(x["opensearch"] for x in sources.values()),
            "local_only_events": report["local_only_events"], "sources": sources}


def _recovered_event(origin: str, ident: str, doc: dict) -> tuple[dict, str, str] | None:
    raw = doc.get("raw_log")
    if isinstance(doc.get("raw_log_json"), str):  # bridge mapping-safe fallback form
        try:
            raw = json.loads(doc["raw_log_json"])
        except ValueError:
            return None
    if not isinstance(raw, dict) or not isinstance(raw.get("metadata"), dict):
        return None
    if raw["metadata"].get("origin") != origin or f"{origin}:{raw.get('eventID')}" != ident:
        return None
    event = _redact(dict(raw))
    status = "review" if doc.get("is_incident") else "informational"
    event["metadata"] = {**raw["metadata"], "recovered_from_opensearch": True,
                         "guardian": {"incident_id": doc.get("incident_id"),
                                      "risk_score": doc.get("risk_score", 0), "status": status}}
    reason = str(doc.get("xdr_assessment") or ("CloudGuardian security incident" if status == "review"
                                               else "CloudGuardian routine event"))
    return event, status, reason


@router.get("/reconciliation")
def reconciliation():
    """Compare the CloudLoom catalogue with CloudGuardian's OpenSearch events index."""
    with httpx.Client(timeout=60) as client:
        return _summarise(_reconcile(client))


@router.post("/reconciliation/recover")
def reconciliation_recover():
    """Catalogue OpenSearch events that CloudLoom never recorded (additive only)."""
    if not INGEST_LOCK.acquire(blocking=False):
        raise HTTPException(409, "Another ingestion job is running")
    try:
        servers, headers = _guardian_endpoints()
        recovered, skipped, datasets = 0, [], {}
        with httpx.Client(timeout=60) as client:
            report = _reconcile(client)
            for origin in GUARDIAN_ORIGINS:
                missing = report["sources"][origin]["missing_from_catalogue"]
                for offset in range(0, len(missing), 200):
                    batch = missing[offset:offset + 200]
                    response = client.post(f"{servers[origin]}/documents", json={"ids": batch},
                                           headers=headers)
                    response.raise_for_status()
                    docs = {d.get("event_id"): d for d in response.json()["documents"]}
                    with connect() as conn:
                        for ident in batch:
                            item = _recovered_event(origin, ident, docs.get(ident) or {})
                            if item is None:
                                skipped.append(ident)
                                continue
                            event, status, reason = item
                            dataset = str(event["metadata"].get("dataset_id") or "cl-recovered")
                            cur = conn.execute(
                                "INSERT OR IGNORE INTO events(id,dataset,status,reason,payload) VALUES(?,?,?,?,?)",
                                (ident, dataset, status, reason, json.dumps(event, ensure_ascii=False, default=str)))
                            if cur.rowcount:
                                recovered += 1
                                entry = datasets.setdefault(dataset, {"count": 0, "origins": set()})
                                entry["count"] += 1
                                entry["origins"].add(origin)
        with connect() as conn:
            for dataset, entry in datasets.items():
                if conn.execute("SELECT 1 FROM datasets WHERE dataset_id=?", (dataset,)).fetchone():
                    conn.execute("UPDATE datasets SET accepted = accepted + ? WHERE dataset_id=?",
                                 (entry["count"], dataset))
                    continue
                origins = entry["origins"]
                mode = "both" if len(origins) > 1 else ("synthetic" if "synthetic" in origins else "real")
                conn.execute(
                    "INSERT INTO datasets(dataset_id,mode,created_at,requested,accepted,details) VALUES(?,?,?,?,?,?)",
                    (dataset, mode, datetime.now(timezone.utc).isoformat(), entry["count"], entry["count"],
                     json.dumps({"errors": [], "recovered": True, "failed_count": 0,
                                 "correlation_id": "reconciliation"})))
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(502, detail=_diagnostic_detail(
            f"Reconciliation recovery failed: {type(exc).__name__}", service="cloudguardian",
            stage="recover", status_code=502, upstream_detail=str(exc),
            exception_type=type(exc).__name__, correlation_id="reconciliation")) from exc
    finally:
        INGEST_LOCK.release()
    with httpx.Client(timeout=60) as client:
        after = _summarise(_reconcile(client))
    return {"recovered": recovered, "unrecoverable": len(skipped), "unrecoverable_sample": skipped[:25],
            "datasets": sorted(datasets), "after": after}


# Scheduled polling is opt-in and local to this single Uvicorn worker. It never
# creates AWS resources; restarting the process leaves the scheduler stopped.
JOB_STOP = threading.Event()
JOB_RUN = threading.Event()
JOB_THREAD = None
JOB_STATE = {"state": "stopped", "last_run": None, "last_error": None, "last_result": None,
             "interval_seconds": None, "mode": None, "next_run": None, "runs": 0}


class JobControl(BaseModel):
    action: Literal["start", "pause", "resume", "stop"]
    mode: Literal["synthetic", "real", "both"] = "real"
    interval_seconds: int = Field(300, ge=60, le=86400)
    provider: Literal["aws", "azure", "gcp"] = "aws"
    scenario: Scenario = "privilege_escalation"
    count: int = Field(20, ge=5, le=200)
    max_objects: int = Field(10, ge=1, le=25)


def _run_scheduler(request: IngestRequest, interval: int):
    while not JOB_STOP.is_set():
        if JOB_RUN.is_set():
            try:
                JOB_STATE["last_result"] = perform_ingest(request)
                JOB_STATE["last_error"] = None
            except Exception as exc:
                JOB_STATE["last_error"] = f"{type(exc).__name__}: {getattr(exc, 'detail', 'Ingestion failed')}"
            now = datetime.now(timezone.utc)
            JOB_STATE["last_run"] = now.isoformat()
            JOB_STATE["runs"] = int(JOB_STATE.get("runs") or 0) + 1
            JOB_STATE["next_run"] = datetime.fromtimestamp(now.timestamp() + interval, timezone.utc).isoformat()
            JOB_STOP.wait(interval)
        else:
            JOB_STOP.wait(1)
    JOB_STATE["state"] = "stopped"
    JOB_STATE["next_run"] = None
    JOB_RUN.clear()


def _job_snapshot() -> dict:
    snapshot = dict(JOB_STATE)
    # The worker may exit between a stop request and the liveness check.
    if snapshot["state"] == "stopping" and not (JOB_THREAD and JOB_THREAD.is_alive()):
        snapshot["state"] = JOB_STATE["state"] = "stopped"
        snapshot["next_run"] = JOB_STATE["next_run"] = None
    return snapshot


@router.get("/ingestion/status")
def ingestion_status():
    if accounts.enabled():
        from .workspace_jobs import snapshot
        return snapshot(accounts.user_id())
    return _job_snapshot()


@router.post("/ingestion/control")
def ingestion_control(request: JobControl):
    if accounts.enabled():
        from .workspace_jobs import control
        return control(accounts.user_id(), request, perform_ingest, _configured, IngestRequest)
    global JOB_THREAD
    action = request.action
    if action == "start":
        if JOB_THREAD is not None and JOB_THREAD.is_alive():
            raise HTTPException(409, "Scheduled job is already running")
        flags = _configured()
        if request.mode in ("real", "both") and not flags["real"]:
            raise HTTPException(409, "Real AWS source is not configured")
        if request.mode in ("synthetic", "both") and not flags["synthetic"]:
            raise HTTPException(409, "SynthoSec is not configured")
        if not flags["guardian"]:
            raise HTTPException(409, "CloudGuardian is not configured")
        JOB_STOP.clear()
        JOB_RUN.set()
        JOB_STATE.update({"state": "running", "last_run": None, "last_error": None,
                          "last_result": None, "interval_seconds": request.interval_seconds,
                          "mode": request.mode, "next_run": None, "runs": 0})
        payload = IngestRequest(mode=request.mode, provider=request.provider,
                                scenario=request.scenario, count=request.count,
                                max_objects=request.max_objects)
        JOB_THREAD = threading.Thread(target=_run_scheduler,
                                      args=(payload, request.interval_seconds), daemon=True)
        JOB_THREAD.start()
    elif action == "pause":
        if not JOB_THREAD or not JOB_THREAD.is_alive():
            raise HTTPException(409, "No active job")
        JOB_RUN.clear()
        JOB_STATE["state"] = "paused"
    elif action == "resume":
        if not JOB_THREAD or not JOB_THREAD.is_alive():
            raise HTTPException(409, "No active job")
        JOB_RUN.set()
        JOB_STATE["state"] = "running"
    elif action == "stop":
        JOB_RUN.clear()
        JOB_STOP.set()
        JOB_STATE["state"] = "stopping" if JOB_THREAD and JOB_THREAD.is_alive() else "stopped"
    return _job_snapshot()

