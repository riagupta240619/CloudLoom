import json
import os
import sqlite3
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from typing import Literal
from .core import generate, classify

app = FastAPI(title="CloudLoom")
db = Path(os.getenv("CLOUDLOOM_DB", "output/cloudloom.db"))

def connect():
    db.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db)
    conn.execute("CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, dataset TEXT, status TEXT, reason TEXT, payload TEXT)")
    return conn

class GenerateRequest(BaseModel):
    count: int = Field(20, ge=1, le=1000)
    scenario: Literal["routine", "denied"] = "routine"

@app.get("/")
def home():
    return FileResponse(Path(__file__).with_name("index.html"))

@app.get("/health")
def health():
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
        rows = conn.execute("SELECT status, reason, payload FROM events ORDER BY rowid DESC LIMIT 200").fetchall()
    return [{"status": s, "reason": r, "event": json.loads(p)} for s,r,p in rows]

@app.get("/api/stats")
def stats():
    with connect() as conn:
        rows = dict(conn.execute("SELECT status, COUNT(*) FROM events GROUP BY status"))
    return {"total": sum(rows.values()), "review": rows.get("review", 0), "informational": rows.get("informational", 0)}

@app.get("/api/export")
def export():
    with connect() as conn:
        rows = conn.execute("SELECT payload FROM events ORDER BY rowid").fetchall()
    return Response("".join(p+"\n" for (p,) in rows), media_type="application/x-ndjson", headers={"Content-Disposition": "attachment; filename=cloudloom-synthetic.jsonl"})
