"""Persistent, single-worker workspace scheduler.

A job record survives a restart. Each claimed cycle is retried after a crash
via a bounded lease. Only one Uvicorn worker/replica is supported.
"""
from __future__ import annotations
import json
import secrets
import threading
import time
from datetime import datetime, timezone
from fastapi import HTTPException
from .accounts import registry, workspace

_lock = threading.RLock()
_stop = threading.Event()
_thread = None
LEASE = 900


def _iso(value):
    return datetime.fromtimestamp(value, timezone.utc).isoformat() if value else None


def _blank():
    return {"state":"stopped","last_run":None,"last_error":None,"last_result":None,
            "interval_seconds":None,"mode":None,"next_run":None,"runs":0}


def _row(row):
    if row is None:
        return _blank()
    payload=json.loads(row["payload"])
    return {"state":row["state"],"last_run":_iso(row["last_run"]),
            "last_error":row["last_error"],"last_result":json.loads(row["last_result"]) if row["last_result"] else None,
            "interval_seconds":row["interval"],"mode":payload["mode"],
            "next_run":_iso(row["due"]) if row["state"]=="running" else None,"runs":row["runs"]}


def snapshot(owner):
    with registry() as conn:
        return _row(conn.execute("SELECT * FROM jobs WHERE owner=?", (owner,)).fetchone())


def _claim(now):
    from .account_email import required
    with registry() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row=conn.execute("""SELECT j.* FROM jobs j JOIN users u ON u.id=j.owner
            WHERE j.state='running' AND j.due<=? AND j.lease_until<=?
            AND (?=0 OR EXISTS (SELECT 1 FROM verified_email v WHERE v.owner=j.owner))
            ORDER BY j.due LIMIT 1""",(now,now,int(required()))).fetchone()
        if not row:
            return None
        claim=secrets.token_hex(16)
        conn.execute("UPDATE jobs SET lease_until=?,claim=? WHERE owner=?",(now+LEASE,claim,row["owner"]))
        return dict(row),claim


def run_once(ingest,model,now=None):
    item=_claim(int(time.time()) if now is None else now)
    if not item:
        return False
    row,claim=item
    token=workspace.set(row["owner"])
    result=None
    error=None
    try:
        result=ingest(model(**json.loads(row["payload"])))
    except Exception as exc:
        error=type(exc).__name__+": ingestion failed; check source status"
    finally:
        workspace.reset(token)
    finished=int(time.time()) if now is None else now
    with registry() as conn:
        conn.execute("""UPDATE jobs SET last_result=?,last_error=?,last_run=?,due=?,
            runs=runs+1,lease_until=0,claim='' WHERE owner=? AND claim=?""",
            (json.dumps(result) if result is not None else None,error,finished,
             finished+row["interval"],row["owner"],claim))
    return True


def _loop(ingest,model):
    while not _stop.is_set():
        try:
            worked=run_once(ingest,model)
        except Exception:
            worked=False
        if not worked:
            _stop.wait(2)


def start_worker(ingest,model):
    global _thread
    with _lock:
        if _thread and _thread.is_alive():
            return
        # The documented deployment has one replica. In-flight cycles from
        # a terminated process can safely be attempted again.
        with registry() as conn:
            conn.execute("UPDATE jobs SET lease_until=0,claim='' WHERE lease_until>0")
        _stop.clear()
        _thread=threading.Thread(target=_loop,args=(ingest,model),daemon=True)
        _thread.start()


def stop_worker():
    _stop.set()


def control(owner,request,ingest,configured,model):
    now=int(time.time())
    if request.action=="start":
        flags=configured()
        if not flags["guardian"] or (request.mode in ("real","both") and not flags["real"]) or (request.mode in ("synthetic","both") and not flags["synthetic"]):
            raise HTTPException(409,"Required sources are not configured")
        payload=model(mode=request.mode,provider=request.provider,scenario=request.scenario,count=request.count,max_objects=request.max_objects)
    with registry() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row=conn.execute("SELECT * FROM jobs WHERE owner=?",(owner,)).fetchone()
        if request.action=="start":
            if row and (row["state"] in ("running","paused") or row["lease_until"]>now):
                raise HTTPException(409,"Scheduled job already active")
            if conn.execute("SELECT COUNT(*) FROM jobs WHERE state IN ('running','paused')").fetchone()[0]>=20:
                raise HTTPException(429,"Server scheduler capacity reached")
            conn.execute("""INSERT INTO jobs(owner,state,payload,interval,due,runs,lease_until,claim)
                VALUES(?,'running',?,?,?,0,0,'') ON CONFLICT(owner) DO UPDATE SET
                state='running',payload=excluded.payload,interval=excluded.interval,due=excluded.due,
                runs=0,lease_until=0,claim='',last_run=NULL,last_result=NULL,last_error=NULL""",
                (owner,payload.model_dump_json(),request.interval_seconds,now))
        elif request.action=="stop":
            if row:
                conn.execute("UPDATE jobs SET state='stopped' WHERE owner=?",(owner,))
        elif not row or row["state"]=="stopped":
            raise HTTPException(409,"No active job")
        elif request.action=="pause":
            conn.execute("UPDATE jobs SET state='paused' WHERE owner=?",(owner,))
        elif request.action=="resume":
            conn.execute("UPDATE jobs SET state='running',due=? WHERE owner=?",(now,owner))
        return _row(conn.execute("SELECT * FROM jobs WHERE owner=?",(owner,)).fetchone())
