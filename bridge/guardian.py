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
    results = []
    for raw in body.events:
        try:
            output = incident_pipeline.process_event(raw)
            event_repository.save_event(output)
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
