import json
import os
import sqlite3
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from typing import Literal
from .core import generate, classify
from . import accounts
from .exporting import ExportFormat, render, validate_origin

app = FastAPI(title="CloudLoom")
db = Path(os.getenv("CLOUDLOOM_DB", "output/cloudloom.db"))

class _ClosingConnection(sqlite3.Connection):
    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            return super().__exit__(exc_type, exc_val, exc_tb)
        finally:
            self.close()


def connect():
    target = accounts.db_path(db)
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    conn = sqlite3.connect(target, timeout=30, factory=_ClosingConnection)
    conn.execute("CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, dataset TEXT, status TEXT, reason TEXT, payload TEXT)")
    conn.execute("CREATE TABLE IF NOT EXISTS datasets (dataset_id TEXT PRIMARY KEY, mode TEXT, created_at TEXT, requested INTEGER, accepted INTEGER, details TEXT)")
    conn.execute("CREATE TABLE IF NOT EXISTS s3_checkpoints (object_key TEXT, etag TEXT, PRIMARY KEY (object_key, etag))")
    return conn

class GenerateRequest(BaseModel):
    count: int = Field(20, ge=1, le=1000)
    scenario: Literal["routine", "denied"] = "routine"

@app.get("/health")
def health():
    if accounts.enabled():
        with accounts.registry() as conn:
            conn.execute("SELECT 1")
    else:
        with connect() as conn:
            conn.execute("SELECT 1")
    return {"status": "ok"}

@app.post("/api/generate")
def create(body: GenerateRequest):
    events = generate(body.count, body.scenario)
    with connect() as conn:
        for event in events:
            status, reason = classify(event)
            conn.execute("INSERT INTO events VALUES (?, ?, ?, ?, ?)", (event["eventID"], event["metadata"]["dataset_id"], status, reason, json.dumps(event)))
    return {"dataset_id": events[0]["metadata"]["dataset_id"], "count": len(events)}

@app.get("/api/events")
def events():
    with connect() as conn:
        rows = conn.execute("SELECT status, reason, payload FROM events ORDER BY rowid DESC LIMIT 2000").fetchall()
    return [{"status": s, "reason": r, "event": json.loads(p)} for s,r,p in rows]

@app.delete("/api/events")
def clear_events():
    with connect() as conn:
        conn.execute("DELETE FROM events")
        conn.execute("DELETE FROM datasets")
        conn.execute("DELETE FROM s3_checkpoints")
    # Only the local CloudLoom catalogue is reset. CloudGuardian's OpenSearch
    # telemetry is never deleted here; /api/reconciliation reports it.
    return {"status": "cleared", "scope": "cloudloom_catalog", "opensearch": "retained"}

@app.get("/api/stats")
def stats():
    with connect() as conn:
        rows = dict(conn.execute("SELECT status, COUNT(*) FROM events GROUP BY status"))
    with connect() as conn:
        origins = [json.loads(p[0]).get("metadata", {}).get("origin") for p in conn.execute("SELECT payload FROM events")]
    return {"total": sum(rows.values()), "review": rows.get("review", 0),
            "informational": rows.get("informational", 0),
            "synthetic": sum(x in ("synthetic", "cloudloom") for x in origins),
            "real": sum(x == "real_aws" for x in origins)}

@app.get("/api/export")
def export(format: ExportFormat = "jsonl", origin: str | None = None):
    """Export the catalogue as JSONL (default), a JSON array or CSV, optionally per source."""
    origin = validate_origin(origin)
    query = "SELECT payload, status, reason FROM events"
    params: tuple = ()
    if origin:
        query += " WHERE json_extract(payload, '$.metadata.origin') = ?"
        params = (origin,)
    with connect() as conn:
        rows = conn.execute(query + " ORDER BY rowid", params).fetchall()
    name = f"cloudloom-{origin.replace('_', '-')}" if origin else "cloudloom-all-sources"
    return render(((json.loads(p), st, r) for p, st, r in rows), format, name)

from .unified import router as unified_router, perform_ingest, IngestRequest

@app.on_event("startup")
def start_personal_scheduler():
    if accounts.enabled():
        from .workspace_jobs import start_worker
        start_worker(perform_ingest, IngestRequest)

@app.on_event("shutdown")
def stop_personal_scheduler():
    from .workspace_jobs import stop_worker
    stop_worker()

app.include_router(unified_router)
accounts.install(app)
from .connector_api import router as connector_router
app.include_router(connector_router)

# Serve Frontend SPA
dist_dir = Path(__file__).parent / "dist"
if not dist_dir.exists():
    alt_dist = Path(__file__).parent.parent / "frontend" / "dist"
    if alt_dist.exists():
        dist_dir = alt_dist

if dist_dir.exists() and (dist_dir / "assets").exists():
    app.mount("/assets", StaticFiles(directory=dist_dir / "assets"), name="assets")

@app.get("/{full_path:path}")
def serve_spa(full_path: str = ""):
    if full_path.startswith("api/") or full_path == "health":
        raise HTTPException(status_code=404, detail="Not Found")
    
    if dist_dir.exists():
        target_file = dist_dir / full_path
        if full_path and target_file.resolve().is_relative_to(dist_dir.resolve()) and target_file.is_file():
            return FileResponse(target_file)
        index_file = dist_dir / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)

    fallback = Path(__file__).with_name("index.html")
    if fallback.is_file():
        return FileResponse(fallback)
    raise HTTPException(status_code=404, detail="Frontend build not found")
