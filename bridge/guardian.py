"""Private CloudLoom adapter around the original CloudGuardian pipeline."""
import os
import secrets
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from typing import Any
from app.pipeline.incident_pipeline import incident_pipeline
from app.storage.event_repository import event_repository
from app.storage.incident_repository import incident_repository
from app.storage.opensearch_client import client as search_client

app = FastAPI(title="CloudGuardian internal bridge", docs_url=None, redoc_url=None, openapi_url=None)
BRIDGE_TOKEN = os.getenv("BRIDGE_TOKEN", "")
SOURCE = os.getenv("GUARDIAN_SOURCE", "")
if SOURCE not in ("synthetic", "real_aws"):
    raise RuntimeError("GUARDIAN_SOURCE must identify a dedicated source process")
if len(BRIDGE_TOKEN) < 32:
    raise RuntimeError("BRIDGE_TOKEN must contain at least 32 characters")


class AnalyzeBatch(BaseModel):
    events: list[dict[str, Any]] = Field(min_length=1, max_length=700)


@app.get("/health")
def health():
    if not search_client.ping():
        raise HTTPException(503, "OpenSearch unavailable")
    return {"status": "ok", "engine": "CloudGuardian"}


@app.post("/analyze")
def analyze(body: AnalyzeBatch, x_bridge_token: str = Header(default="")):
    if not secrets.compare_digest(x_bridge_token, BRIDGE_TOKEN):
        raise HTTPException(401, "Unauthorized")
    if not search_client.ping():
        raise HTTPException(503, "OpenSearch unavailable")
    if any(raw.get("metadata", {}).get("origin") != SOURCE for raw in body.events):
        raise HTTPException(400, "Cross-source analysis is not allowed")
    results = []
    for raw in body.events:
        try:
            output = incident_pipeline.process_event(raw)
            # Namespace IDs to prevent synthetic/real cross-source overwrite.
            source_id = str(output.get("event_id") or raw.get("eventID") or "")
            output["event_id"] = SOURCE + ":" + source_id
            if output.get("incident_id"):
                output["incident_id"] = SOURCE + ":" + str(output["incident_id"])
            output["cloudloom_origin"] = SOURCE
            output["cloudloom_dataset_id"] = raw.get("metadata", {}).get("dataset_id")
            saved = event_repository.save_event(output)
            if not search_client.exists(index="events", id=saved["event_id"]):
                raise RuntimeError("CloudGuardian OpenSearch event persistence failed")
            is_incident = bool(output.get("is_incident"))
            if is_incident:
                ident = output.get("incident_id")
                if not ident:
                    raise ValueError("CloudGuardian incident has no identifier")
                if not incident_repository.get_incident(ident):
                    incident_repository.save_incident(output)
            results.append({"status": "review" if is_incident else "informational",
                            "reason": output.get("xdr_assessment") or
                                      ("CloudGuardian security incident" if is_incident else "CloudGuardian routine event"),
                            "incident_id": output.get("incident_id"),
                            "risk_score": output.get("risk_score", 0)})
        except Exception as exc:
            raise HTTPException(502, f"CloudGuardian processing error: {type(exc).__name__}") from exc
    return {"results": results}
