"""Private CloudLoom adapter around the original CloudGuardian pipeline."""
from datetime import datetime, timezone
import json
import logging
import os
import re
import secrets
import threading
from collections import OrderedDict
import uuid
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from typing import Any
from app.pipeline.incident_pipeline import incident_pipeline
from app.storage.event_repository import event_repository
from app.storage.incident_repository import incident_repository
from app.storage.opensearch_client import client as search_client
from app.utils.redaction import redact_sensitive_data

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


class DocumentRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)


_tenant_lock = threading.RLock()
_engines = OrderedDict()

def _workspace(value: str) -> str:
    multi = os.getenv("CLOUDLOOM_MULTIUSER", "").lower() == "true"
    if multi and not re.fullmatch(r"[a-f0-9]{32}", value):
        raise HTTPException(401, "Workspace required")
    if not multi and value:
        raise HTTPException(400, "Workspace mode disabled")
    return value

def _prefix(owner: str) -> str:
    return (owner + ":" if owner else "") + SOURCE + ":"

def _process(raw, owner):
    if not owner:
        return incident_pipeline.process_event(raw)
    # Upstream IncidentPipeline uses its module-level correlation engine.
    # Serialize the replacement and restore it even on failure.
    import importlib
    module = importlib.import_module("app.pipeline.incident_pipeline")
    from app.correlation.correlation_engine import CorrelationEngine
    with _tenant_lock:
        engine = _engines.get(owner)
        if engine is None:
            engine = CorrelationEngine()
            _engines[owner] = engine
        _engines.move_to_end(owner)
        while len(_engines) > 32:
            _engines.popitem(last=False)
        previous = module.correlation_engine
        module.correlation_engine = engine
        try:
            return incident_pipeline.process_event(raw)
        finally:
            module.correlation_engine = previous


def _authorize(token: str) -> None:
    if not secrets.compare_digest(token, BRIDGE_TOKEN):
        raise HTTPException(401, "Unauthorized")


_RAW_JSON_TEMPLATE = "cloudloom_raw_log_json"
_MAPPING_READY: set[str] = set()


def _ensure_raw_json_mapping(index: str) -> None:
    """Map any `raw_log_json` field as stored-only text (added once, non-destructively)."""
    if index in _MAPPING_READY:
        return
    try:
        if search_client.indices.exists(index=index):
            mapping = search_client.indices.get_mapping(index=index)[index]["mappings"]
            templates = mapping.get("dynamic_templates", [])
            if not any(_RAW_JSON_TEMPLATE in t for t in templates):
                templates = templates + [{_RAW_JSON_TEMPLATE: {
                    "match": "raw_log_json", "mapping": {"type": "text", "index": False}}}]
                search_client.indices.put_mapping(index=index, body={"dynamic_templates": templates})
        _MAPPING_READY.add(index)
    except Exception:
        logger.warning("Could not add raw_log_json mapping template to %s", index, exc_info=True)


def _mapping_safe(value: Any) -> Any:
    """Copy of a document whose nested `raw_log` objects cannot conflict with mappings.

    CloudTrail `requestParameters`/`responseElements` are polymorphic (an IAM
    policy Principal may be "*" or {"AWS": ...}). When real and synthetic
    events disagree, OpenSearch rejects the later shape. The fallback keeps the
    complete redacted raw event as a stored-only JSON string (`raw_log_json`)
    plus the top-level scalar fields for search, so no telemetry is lost.
    """
    if isinstance(value, list):
        return [_mapping_safe(item) for item in value]
    if not isinstance(value, dict):
        return value
    out: dict[str, Any] = {}
    for key, item in value.items():
        if key == "raw_log" and isinstance(item, dict):
            clean = redact_sensitive_data(item)
            summary = {k: v for k, v in clean.items() if not isinstance(v, (dict, list))}
            if isinstance(clean.get("metadata"), dict):
                summary["metadata"] = {k: v for k, v in clean["metadata"].items()
                                       if not isinstance(v, (dict, list))}
            out["raw_log"] = summary
            out["raw_log_json"] = json.dumps(clean, ensure_ascii=False, default=str, sort_keys=True)
            out["raw_log_format"] = "json_string"
        else:
            out[key] = _mapping_safe(item)
    return out


def _persist(save, doc: dict[str, Any], index: str, ident: str) -> bool:
    """Save a document; on rejection retry once in mapping-safe form.

    Returns True when the mapping-safe fallback was needed.
    """
    try:
        save(dict(doc))
    except Exception:
        logger.warning("OpenSearch rejected %s document %s; retrying mapping-safe form",
                       index, ident, exc_info=True)
    if search_client.exists(index=index, id=ident):
        return False
    _ensure_raw_json_mapping(index)
    save(dict(_mapping_safe(doc)))
    if not search_client.exists(index=index, id=ident):
        raise RuntimeError(f"CloudGuardian OpenSearch {index} persistence failed")
    logger.info("Stored %s document %s with raw_log_json fallback", index, ident)
    return True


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


def _normalize_output_for_storage(output: dict[str, Any], raw: dict[str, Any], owner: str = "") -> dict[str, Any]:
    """Ensure IDs are namespaced by source and all OpenSearch date fields are ISO-8601."""
    doc = dict(output)
    source_id = str(doc.get("event_id") or raw.get("eventID") or uuid.uuid4().hex)
    doc["event_id"] = _prefix(owner) + source_id
    if doc.get("incident_id"):
        doc["incident_id"] = _prefix(owner) + str(doc["incident_id"])
    doc["cloudloom_origin"] = SOURCE
    if owner:
        doc["cloudloom_workspace"] = owner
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
    x_workspace: str = Header(default=""),
):
    correlation_id = x_correlation_id or uuid.uuid4().hex[:12]
    _authorize(x_bridge_token)
    owner = _workspace(x_workspace if isinstance(x_workspace, str) else "")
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
        doc: dict[str, Any] | None = None
        event_persisted = False
        try:
            output = _process(raw, owner)
            stage = "output_normalization"
            doc = _normalize_output_for_storage(output, raw, owner)

            stage = "event_persistence"
            fallback = _persist(event_repository.save_event, doc, "events", doc["event_id"])
            event_persisted = True

            is_incident = bool(doc.get("is_incident"))
            if is_incident:
                stage = "incident_persistence"
                ident = doc.get("incident_id")
                if not ident:
                    raise ValueError("CloudGuardian incident has no identifier")
                # Never overwrite an existing incident (it may carry analyst notes).
                if not search_client.exists(index="incidents", id=ident):
                    fallback = _persist(incident_repository.save_incident, doc, "incidents", ident) or fallback

            processed_count += 1
            results.append({
                "ok": True,
                "event_id": doc["event_id"].removeprefix(owner + ":") if owner else doc["event_id"],
                "status": "review" if is_incident else "informational",
                "reason": doc.get("xdr_assessment")
                or ("CloudGuardian security incident" if is_incident else "CloudGuardian routine event"),
                "incident_id": doc.get("incident_id"),
                "risk_score": doc.get("risk_score", 0),
                "raw_log_fallback": fallback,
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
            failure = {
                "ok": False,
                "event_id": f"{SOURCE}:{raw_id}",
                "status": "error",
                "stage": stage,
                "error_type": type(exc).__name__,
                "reason": sanitized,
                "incident_id": None,
                "risk_score": 0,
                # The event document is already in OpenSearch (e.g. only the
                # incident write failed). CloudLoom must catalogue it so both
                # stores stay consistent instead of leaving an orphan.
                "event_persisted": event_persisted,
            }
            if event_persisted and doc is not None:
                failure["verdict_status"] = "review" if doc.get("is_incident") else "informational"
                failure["incident_id"] = doc.get("incident_id")
                failure["risk_score"] = doc.get("risk_score", 0)
            results.append(failure)

    # Only fail the whole request when nothing reached OpenSearch; otherwise the
    # caller needs the per-event results to catalogue persisted documents.
    if processed_count == 0 and failed_count > 0 and not any(r.get("event_persisted") for r in results):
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


@app.get("/inventory")
def inventory(x_bridge_token: str = Header(default=""), x_workspace: str = Header(default="")):
    """List every OpenSearch event ID owned by this source (read-only)."""
    _authorize(x_bridge_token)
    owner = _workspace(x_workspace if isinstance(x_workspace, str) else "")
    ids: list[str] = []
    body: dict[str, Any] = {
        "size": 1000,
        "_source": False,
        "query": {"prefix": {"event_id": _prefix(owner)}},
        "sort": [{"event_id": "asc"}],
    }
    try:
        if not search_client.indices.exists(index="events"):
            return {"source": SOURCE, "count": 0, "ids": []}
        while True:
            hits = search_client.search(index="events", body=body)["hits"]["hits"]
            if not hits:
                break
            ids.extend(hit["_id"].removeprefix(owner + ":") if owner else hit["_id"] for hit in hits)
            body["search_after"] = hits[-1]["sort"]
    except Exception as exc:
        logger.exception("CloudGuardian inventory failed source=%s", SOURCE)
        raise HTTPException(503, f"OpenSearch inventory failed: {_sanitize_error(exc)}") from exc
    return {"source": SOURCE, "count": len(ids), "ids": ids}


@app.post("/documents")
def documents(body: DocumentRequest, x_bridge_token: str = Header(default=""), x_workspace: str = Header(default="")):
    """Return stored CloudGuardian event documents for this source (read-only)."""
    _authorize(x_bridge_token)
    owner = _workspace(x_workspace if isinstance(x_workspace, str) else "")
    if any(not ident.startswith(f"{SOURCE}:") for ident in body.ids):
        raise HTTPException(400, "Cross-source document access is not allowed")
    try:
        response = search_client.mget(index="events", body={"ids": [owner + ":" + ident if owner else ident for ident in body.ids]})
    except Exception as exc:
        logger.exception("CloudGuardian document lookup failed source=%s", SOURCE)
        raise HTTPException(503, f"OpenSearch lookup failed: {_sanitize_error(exc)}") from exc
    found = [dict(d["_source"]) for d in response.get("docs", []) if d.get("found")]
    if owner:
        found = [d for d in found if d.get("cloudloom_workspace") == owner and str(d.get("event_id", "")).startswith(_prefix(owner))]
        for doc in found:
            doc["event_id"] = doc["event_id"].removeprefix(owner + ":")
    return {"documents": found}
