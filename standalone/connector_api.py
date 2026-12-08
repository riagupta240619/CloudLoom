"""Read-only, origin-scoped pull API for a personal Wazuh connector."""
import hashlib
import json
import time
from pydantic import BaseModel, Field
from .accounts import registry, user_id
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response
from .server import connect

router = APIRouter(prefix="/api/connector")


@router.get("/datasets")
def datasets(request: Request, after: int = Query(0,ge=0), limit: int = Query(50,ge=1,le=100)):
    origin = request.state.connector_origin
    with connect() as conn:
        rows = conn.execute("""SELECT d.rowid,d.dataset_id FROM datasets d
            WHERE d.rowid>? AND EXISTS (SELECT 1 FROM events e WHERE e.dataset=d.dataset_id
              AND json_extract(e.payload,'$.metadata.origin')=?)
            ORDER BY d.rowid LIMIT ?""", (after,origin,limit)).fetchall()
    return {"datasets":[{"cursor":i,"dataset_id":d} for i,d in rows]}


def payload_for(ident, origin):
    with connect() as conn:
        rows = conn.execute("""SELECT payload FROM events WHERE dataset=?
            AND json_extract(payload,'$.metadata.origin')=? ORDER BY rowid""",(ident,origin)).fetchall()
    if not rows:
        raise HTTPException(404,"Dataset not found")
    raw = "".join(json.dumps(json.loads(p),ensure_ascii=False,separators=(",",":"))+"\n" for (p,) in rows).encode()
    return raw,len(rows)

@router.get("/datasets/{ident}/download")
@router.get("/datasets/{ident}/manifest")
def dataset(request: Request, ident: str):
    origin=request.state.connector_origin
    raw,count=payload_for(ident,origin)
    if request.url.path.endswith("/manifest"):
        return {"dataset_id":ident,"sha256":hashlib.sha256(raw).hexdigest(),"event_count":count,"origins":[origin]}
    return Response(raw,media_type="application/x-ndjson")


class Staged(BaseModel):
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


@router.post("/datasets/{ident}/staged")
def staged(request: Request,ident: str,body: Staged):
    origin=request.state.connector_origin
    raw,count=payload_for(ident,origin)
    if hashlib.sha256(raw).hexdigest()!=body.sha256:
        raise HTTPException(409,"Dataset changed; staging acknowledgement rejected")
    with registry() as conn:
        conn.execute("""INSERT INTO staged_deliveries VALUES(?,?,?,?,?,?) ON CONFLICT(owner,origin,dataset)
            DO UPDATE SET sha256=excluded.sha256,count=excluded.count,staged_at=excluded.staged_at
            WHERE staged_deliveries.sha256<>excluded.sha256""",
            (user_id(),origin,ident,body.sha256,count,int(time.time())))
    return {"status":"staged","manager_receipt_verified":False}

