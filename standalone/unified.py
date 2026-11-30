"""CloudLoom unified ingestion: SynthoSec -> CloudGuardian and approved CloudTrail S3 -> CloudGuardian.

Only the server's configured S3 location can be labeled REAL_AWS. No AWS
credentials, resource creation or automatic security tests are performed here.
"""
from __future__ import annotations
import gzip
import hashlib
import io
import json
import os
import threading
import uuid
from datetime import datetime, timezone
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .server import connect

router = APIRouter(prefix="/api", tags=["Unified Ingestion"])
INGEST_LOCK = threading.Lock()
MAX_BYTES = 12 * 1024 * 1024
SENSITIVE_KEYS = {"password", "secretaccesskey", "sessiontoken", "authorization",
                  "accesskeyid", "secretkey", "privatekey", "clientsecret"}
MODES = ("synthetic", "real", "both")


class IngestRequest(BaseModel):
    mode: Literal["synthetic", "real", "both"] = "synthetic"
    provider: Literal["aws", "azure", "gcp"] = "aws"
    scenario: Literal["privilege_escalation", "data_exposure", "defense_evasion",
                      "secret_harvesting", "resource_destruction",
                      "persistence_key", "firewall_breach"] = "privilege_escalation"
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
    return {
        "synthetic": bool(os.getenv("SYNTHOSEC_URL")),
        "real": os.getenv("ENABLE_REAL_AWS", "").lower() == "true" and
                bool(os.getenv("AWS_CLOUDTRAIL_BUCKET")) and bool(os.getenv("AWS_CLOUDTRAIL_PREFIX")),
        "guardian": bool(os.getenv("GUARDIAN_SYNTH_URL")) and
                    bool(os.getenv("GUARDIAN_REAL_URL")) and len(os.getenv("BRIDGE_TOKEN", "")) >= 32,
    }


def _fetch_synthetic(request: IngestRequest) -> list[dict]:
    url = os.getenv("SYNTHOSEC_URL", "").rstrip("/")
    if not url:
        raise HTTPException(503, "SynthoSec is not configured")
    try:
        with httpx.Client(timeout=60) as client:
            result = client.post(f"{url}/api/generate/cloud", json={
                "provider": request.provider, "scenario_type": request.scenario, "count": request.count
            }, headers={"X-API-KEY": os.getenv("SYNTHOSEC_API_KEY", "")})
            result.raise_for_status()
        logs = result.json()["logs"]
        if not isinstance(logs, list) or len(logs) != request.count:
            raise ValueError("SynthoSec returned an invalid event count")
        return logs
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(502, f"SynthoSec generation failed: {type(exc).__name__}") from exc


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


def _read_real(max_objects: int, db_conn) -> tuple[list[dict], list[tuple[str, str]], list[str]]:
    if not _configured()["real"]:
        raise HTTPException(409, "Real AWS collection is disabled. Configure ENABLE_REAL_AWS, AWS_CLOUDTRAIL_BUCKET and AWS_CLOUDTRAIL_PREFIX.")
    import boto3
    from botocore.exceptions import BotoCoreError, ClientError
    bucket = os.environ["AWS_CLOUDTRAIL_BUCKET"]
    prefix = os.environ["AWS_CLOUDTRAIL_PREFIX"].strip("/")
    if not prefix or ".." in prefix.split("/"):
        raise HTTPException(400, "Invalid CloudTrail S3 prefix")
    prefix += "/"
    s3 = boto3.client("s3", region_name=os.getenv("AWS_REGION", "ap-south-1"))
    events: list[dict] = []
    checkpoints: list[tuple[str, str]] = []
    errors: list[str] = []
    found = 0
    try:
        paginator = s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=bucket, Prefix=prefix, PaginationConfig={"PageSize": 100}):
            for item in page.get("Contents", []):
                key = item["Key"]
                if not key.endswith((".json.gz", ".json", ".jsonl", ".ndjson")):
                    continue
                etag = str(item.get("ETag", "")).strip('"')
                if db_conn.execute("SELECT 1 FROM s3_checkpoints WHERE object_key=? AND etag=?", (key, etag)).fetchone():
                    continue
                if found >= max_objects:
                    return events, checkpoints, errors
                found += 1
                try:
                    if item.get("Size", 0) > MAX_BYTES:
                        raise ValueError("S3 object too large")
                    payload = s3.get_object(Bucket=bucket, Key=key)["Body"].read(MAX_BYTES + 1)
                    rows = _decode_cloudtrail(payload, key)
                    if len(events) + len(rows) > 500:
                        errors.append("Event cap of 500 reached; remaining objects will be retried")
                        return events, checkpoints, errors
                    events.extend(rows)
                    checkpoints.append((key, etag))
                except (ValueError, UnicodeError, json.JSONDecodeError, ClientError, OSError) as exc:
                    errors.append(f"Skipped {key.split('/')[-1]}: {type(exc).__name__}")
    except (BotoCoreError, ClientError) as exc:
        raise HTTPException(502, f"CloudTrail S3 collection failed: {type(exc).__name__}") from exc
    return events, checkpoints, errors


def _analyze(events: list[dict]) -> list[dict]:
    """Route each event solely to the corresponding CloudGuardian process."""
    if not events:
        return []
    servers = {
        "synthetic": os.getenv("GUARDIAN_SYNTH_URL", "").rstrip("/"),
        "real_aws": os.getenv("GUARDIAN_REAL_URL", "").rstrip("/"),
    }
    secret = os.getenv("BRIDGE_TOKEN", "")
    if len(secret) < 32:
        raise HTTPException(503, "CloudGuardian bridge is not configured securely")
    results = [None] * len(events)
    try:
        with httpx.Client(timeout=180) as client:
            for origin, endpoint in servers.items():
                selected = [(i, event) for i, event in enumerate(events)
                            if event.get("metadata", {}).get("origin") == origin]
                if not selected:
                    continue
                if not endpoint:
                    raise HTTPException(503, "CloudGuardian source bridge is not configured")
                for offset in range(0, len(selected), 40):
                    chunk = selected[offset:offset + 40]
                    response = client.post(
                        f"{endpoint}/analyze",
                        json={"events": [event for _, event in chunk]},
                        headers={"X-Bridge-Token": secret})
                    response.raise_for_status()
                    verdicts = response.json()["results"]
                    if len(verdicts) != len(chunk):
                        raise ValueError("CloudGuardian result length mismatch")
                    for (index, _), verdict in zip(chunk, verdicts):
                        results[index] = verdict
        if any(result is None for result in results):
            raise ValueError("Missing CloudGuardian analysis verdict")
        return results
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(502, f"CloudGuardian processing failed: {type(exc).__name__}") from exc



def perform_ingest(request: IngestRequest) -> dict:
    if not INGEST_LOCK.acquire(blocking=False):
        raise HTTPException(409, "Another ingestion job is running")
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
            real, checkpoints, errors = _read_real(request.max_objects, conn) if request.mode in ("real", "both") else ([], [], [])
            normalized = [normalize(x, "synthetic", dataset, request.provider) for x in synthetic]
            normalized += [normalize(x, "real_aws", dataset, "aws") for x in real]
            if not normalized:
                return {"dataset_id": None, "count": 0, "duplicates": 0, "errors": errors,
                        "message": "No new CloudTrail records found"}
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
                return {"dataset_id": None, "count": 0, "duplicates": len(normalized),
                        "errors": errors, "synthetic_received": len(synthetic),
                        "real_received": len(real), "message": "All events already processed"}
            results = _analyze(accepted)
            inserted = 0
            for event, verdict in zip(accepted, results):
                event["metadata"]["guardian"] = {"incident_id": verdict.get("incident_id"),
                                                  "risk_score": verdict.get("risk_score", 0),
                                                  "status": verdict.get("status")}
                status = verdict.get("status", "informational")
                if status not in ("review", "informational"):
                    raise HTTPException(502, "Invalid CloudGuardian verdict")
                cur = conn.execute(
                    "INSERT OR IGNORE INTO events(id,dataset,status,reason,payload) VALUES(?,?,?,?,?)",
                    (event["metadata"]["origin"] + ":" + event["eventID"], dataset, status, str(verdict.get("reason", "Analyzed by CloudGuardian")),
                     json.dumps(event, ensure_ascii=False, default=str)))
                inserted += cur.rowcount
            for key, etag in checkpoints:
                conn.execute("INSERT OR REPLACE INTO s3_checkpoints VALUES(?,?)", (key, etag))
            conn.execute("INSERT INTO datasets(dataset_id,mode,created_at,requested,accepted,details) VALUES(?,?,?,?,?,?)",
                         (dataset, request.mode, datetime.now(timezone.utc).isoformat(),
                          len(normalized), inserted, json.dumps({"errors": errors, "source": request.provider,
                                                                 "scenario": request.scenario})))
        return {"dataset_id": dataset, "count": inserted,
                "duplicates": len(normalized) - inserted, "errors": errors,
                "synthetic_received": len(synthetic), "real_received": len(real)}
    finally:
        INGEST_LOCK.release()


@router.get("/sources/status")
def sources_status():
    flags = _configured()
    return {"synthetic": {"configured": flags["synthetic"], "provider": "SynthoSec"},
            "real": {"configured": flags["real"], "bucket": os.getenv("AWS_CLOUDTRAIL_BUCKET", "") if flags["real"] else None,
                     "prefix": os.getenv("AWS_CLOUDTRAIL_PREFIX", "") if flags["real"] else None},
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
def dataset_download(dataset_id: str):
    (_, _, _), events = _dataset(dataset_id)
    data = "".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n" for x in events)
    return Response(content=data, media_type="application/x-ndjson",
                    headers={"Content-Disposition": f'attachment; filename="{dataset_id}.jsonl"'})


@router.post("/datasets/{dataset_id}/publish")
def publish(dataset_id: str):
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
    payload = dataset_download(dataset_id).body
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


# Scheduled polling is opt-in and local to this single Uvicorn worker. It never
# creates AWS resources; restarting the process leaves the scheduler stopped.
JOB_STOP = threading.Event()
JOB_RUN = threading.Event()
JOB_THREAD = None
JOB_STATE = {"state": "stopped", "last_run": None, "last_error": None, "last_result": None,
             "interval_seconds": None, "mode": None}


class JobControl(BaseModel):
    action: Literal["start", "pause", "resume", "stop"]
    mode: Literal["synthetic", "real", "both"] = "real"
    interval_seconds: int = Field(300, ge=60, le=86400)
    provider: Literal["aws", "azure", "gcp"] = "aws"
    scenario: str = "privilege_escalation"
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
            JOB_STATE["last_run"] = datetime.now(timezone.utc).isoformat()
            JOB_STOP.wait(interval)
        else:
            JOB_STOP.wait(1)
    JOB_STATE["state"] = "stopped"
    JOB_RUN.clear()


@router.get("/ingestion/status")
def ingestion_status():
    return dict(JOB_STATE)


@router.post("/ingestion/control")
def ingestion_control(request: JobControl):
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
                          "mode": request.mode})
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
    return dict(JOB_STATE)
