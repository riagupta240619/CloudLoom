"""Private CloudLoom adapter around the original CloudGuardian pipeline."""
from datetime import datetime, timezone
import logging
import os
import re
import secrets
import uuid
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from typing import Any
from app.pipeline.incident_pipeline import incident_pipeline
from app.storage.event_repository import event_repository
from app.storage.incident_repository import incident_repository
from app.storage.opensearch_client import client as search_client

logger = logging.getLogger("cloudloom.guardian_bridge")

app = FastAPI(title="CloudGuardian internal bridge", docs_url=None, redoc_url=None, openapi_url=None)
BRIDGE_TOKEN = os.getenv("BRIDGE_TOKEN", "")
SOURCE = os.getenv("GUARDIAN_SOURCE", "")
if SOURCE not in ("synthetic", "real_aws"):
    raise RuntimeError("GUARDIAN_SOURCE must identify a dedicated source process")
if len(BRIDGE_TOKEN) < 32:
    raise RuntimeError("BRIDGE_TOKEN must contain at least 32 characters")

_SECRET_RE = re.compile(
    r"(AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|(?:secret|token|password|api[_-]?key)\s*[:=]\s*\S+)",
    re.IGNORECASE,
)


class AnalyzeBatch(BaseModel):
    events: list[dict[str, Any]] = Field(min_length=1, max_length=700)


def _sanitize_error(exc: Exception) -> str:
    msg = f"{type(exc).__name__}: {exc}"
    return _SECRET_RE.sub("[REDACTED]", msg)[:400]


def _iso_timestamp(value: Any, fallback: str | None = None) -> str:
    if isinstance(value, datetime):
        dt = value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).isoformat()
    if value is not None:
        text = str(value).strip()
        if text and text.lower() not in ("none", "null"):
            try:
                dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt.astimezone(timezone.utc).isoformat()
            except ValueError:
                pass
    return fallback or datetime.now(timezone.utc).isoformat()


def _normalize_output_for_storage(output: dict[str, Any], raw: dict[str, Any]) -> dict[str, Any]:
    """Ensure IDs are namespaced by source and all OpenSearch date fields are ISO-8601."""
    doc = dict(output)
    source_id = str(doc.get("event_id") or raw.get("eventID") or uuid.uuid4().hex)
    doc["event_id"] = f"{SOURCE}:{source_id}"
    if doc.get("incident_id"):
        doc["incident_id"] = f"{SOURCE}:{doc['incident_id']}"
    doc["cloudloom_origin"] = SOURCE
    doc["cloudloom_dataset_id"] = raw.get("metadata", {}).get("dataset_id")

    now_iso = datetime.now(timezone.utc).isoformat()
    ts_iso = _iso_timestamp(doc.get("timestamp") or doc.get("event_time") or raw.get("eventTime"), fallback=now_iso)
    doc["timestamp"] = ts_iso
    if "created_at" in doc:
        doc["created_at"] = _iso_timestamp(doc.get("created_at"), fallback=now_iso)
    if "updated_at" in doc:
        doc["updated_at"] = _iso_timestamp(doc.get("updated_at"), fallback=now_iso)
    if "ingested_at" in doc:
        doc["ingested_at"] = _iso_timestamp(doc.get("ingested_at"), fallback=now_iso)

    summary = doc.get("event_summary")
    if isinstance(summary, dict):
        summary = dict(summary)
        summary["timestamp"] = _iso_timestamp(summary.get("timestamp"), fallback=ts_iso)
        summary["event_id"] = doc["event_id"]
        doc["event_summary"] = summary

    alerts = doc.get("alerts")
    if isinstance(alerts, list):
        clean_alerts = []
        for alert in alerts:
            if isinstance(alert, dict):
                a_copy = dict(alert)
                if "timestamp" in a_copy:
                    a_copy["timestamp"] = _iso_timestamp(a_copy.get("timestamp"), fallback=ts_iso)
                if isinstance(a_copy.get("event"), dict):
                    ev_copy = dict(a_copy["event"])
                    if "timestamp" in ev_copy:
                        ev_copy["timestamp"] = _iso_timestamp(ev_copy.get("timestamp"), fallback=ts_iso)
                    a_copy["event"] = ev_copy
                clean_alerts.append(a_copy)
            else:
                clean_alerts.append(alert)
        doc["alerts"] = clean_alerts

    return doc


@app.get("/health")
def health():
    if not search_client.ping():
        raise HTTPException(503, "OpenSearch unavailable")
    return {"status": "ok", "engine": "CloudGuardian"}


@app.post("/analyze")
def analyze(
    body: AnalyzeBatch,
    x_bridge_token: str = Header(default=""),
    x_correlation_id: str = Header(default=""),
):
    correlation_id = x_correlation_id or uuid.uuid4().hex[:12]
    if not secrets.compare_digest(x_bridge_token, BRIDGE_TOKEN):
        raise HTTPException(401, "Unauthorized")
    if not search_client.ping():
        raise HTTPException(
            503,
            detail={
                "message": "OpenSearch unavailable",
                "service": "opensearch",
                "stage": "health_check",
                "status_code": 503,
                "correlation_id": correlation_id,
            },
        )
    if any(raw.get("metadata", {}).get("origin") != SOURCE for raw in body.events):
        raise HTTPException(400, "Cross-source analysis is not allowed")

    results: list[dict[str, Any]] = []
    processed_count = 0
    failed_count = 0
    last_failure: dict[str, Any] | None = None

    for raw in body.events:
        raw_id = str(raw.get("eventID") or "unknown")
        stage = "pipeline_processing"
        try:
            output = incident_pipeline.process_event(raw)
            stage = "output_normalization"
            doc = _normalize_output_for_storage(output, raw)

            stage = "event_persistence"
            saved = event_repository.save_event(dict(doc))
            if not search_client.exists(index="events", id=saved["event_id"]):
                raise RuntimeError("CloudGuardian OpenSearch event persistence failed")

            is_incident = bool(doc.get("is_incident"))
            if is_incident:
                stage = "incident_persistence"
                ident = doc.get("incident_id")
                if not ident:
                    raise ValueError("CloudGuardian incident has no identifier")
                if not incident_repository.get_incident(ident):
                    incident_repository.save_incident(dict(doc))
                if not search_client.exists(index="incidents", id=ident):
                    raise RuntimeError("CloudGuardian OpenSearch incident persistence failed")

            processed_count += 1
            results.append({
                "ok": True,
                "event_id": saved["event_id"],
                "status": "review" if is_incident else "informational",
                "reason": doc.get("xdr_assessment")
                or ("CloudGuardian security incident" if is_incident else "CloudGuardian routine event"),
                "incident_id": doc.get("incident_id"),
                "risk_score": doc.get("risk_score", 0),
            })
        except Exception as exc:
            failed_count += 1
            sanitized = _sanitize_error(exc)
            logger.exception(
                "CloudGuardian event processing failed correlation_id=%s source=%s stage=%s event_id=%s",
                correlation_id,
                SOURCE,
                stage,
                raw_id,
            )
            last_failure = {
                "stage": stage,
                "exception_type": type(exc).__name__,
                "upstream_detail": sanitized,
            }
            results.append({
                "ok": False,
                "event_id": f"{SOURCE}:{raw_id}",
                "status": "error",
                "stage": stage,
                "error_type": type(exc).__name__,
                "reason": sanitized,
                "incident_id": None,
                "risk_score": 0,
            })

    if processed_count == 0 and failed_count > 0:
        raise HTTPException(
            502,
            detail={
                "message": f"CloudGuardian failed all {failed_count} events at {last_failure['stage']}",
                "service": "cloudguardian",
                "stage": last_failure["stage"],
                "status_code": 502,
                "exception_type": last_failure["exception_type"],
                "upstream_detail": last_failure["upstream_detail"],
                "correlation_id": correlation_id,
                "processed_count": 0,
                "failed_count": failed_count,
            },
        )

    return {
        "results": results,
        "processed_count": processed_count,
        "failed_count": failed_count,
        "correlation_id": correlation_id,
    }
