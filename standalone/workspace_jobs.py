"""In-process scheduler scoped to authenticated workspace. Stops on restart."""
import threading
from datetime import datetime, timezone, timedelta
from fastapi import HTTPException
from .accounts import workspace

_lock = threading.RLock()
_jobs = {}


class Job:
    def __init__(self):
        self.stop = threading.Event()
        self.run = threading.Event()
        self.thread = None
        self.state = {"state":"stopped","last_run":None,"last_error":None,"last_result":None,
                      "interval_seconds":None,"mode":None,"next_run":None,"runs":0}


def snapshot(owner):
    with _lock:
        return dict(_jobs.get(owner, Job()).state)


def _loop(owner,job,payload,interval,ingest):
    token=workspace.set(owner)
    try:
        while not job.stop.is_set():
            if not job.run.is_set():
                job.stop.wait(1)
                continue
            try:
                result=ingest(payload)
                error=None
            except Exception as exc:
                result=None
                error=f"{type(exc).__name__}: ingestion failed; check source status"
            now=datetime.now(timezone.utc)
            with _lock:
                job.state.update(last_result=result,last_error=error,last_run=now.isoformat(),
                                 next_run=(now+timedelta(seconds=interval)).isoformat(),runs=job.state["runs"]+1)
            job.stop.wait(interval)
    finally:
        workspace.reset(token)
        with _lock:
            job.state.update(state="stopped",next_run=None)
            job.run.clear()


def control(owner,request,ingest,configured,model):
    with _lock:
        job=_jobs.setdefault(owner,Job())
        if request.action=="start":
            if job.thread and job.thread.is_alive():
                raise HTTPException(409,"Scheduled job already running")
            flags=configured()
            if not flags["guardian"] or (request.mode in ("real","both") and not flags["real"]) or (request.mode in ("synthetic","both") and not flags["synthetic"]):
                raise HTTPException(409,"Required sources are not configured")
            if sum(bool(j.thread and j.thread.is_alive()) for j in _jobs.values())>=20:
                raise HTTPException(429,"Server scheduler capacity reached")
            payload=model(mode=request.mode,provider=request.provider,scenario=request.scenario,count=request.count,max_objects=request.max_objects)
            job.stop.clear()
            job.run.set()
            job.state.update(state="running",last_run=None,last_error=None,last_result=None,
                             interval_seconds=request.interval_seconds,mode=request.mode,next_run=None,runs=0)
            job.thread=threading.Thread(target=_loop,args=(owner,job,payload,request.interval_seconds,ingest),daemon=True)
            job.thread.start()
        elif request.action=="stop":
            job.stop.set()
            job.run.clear()
            job.state["state"]="stopping" if job.thread and job.thread.is_alive() else "stopped"
        else:
            if not job.thread or not job.thread.is_alive() or job.stop.is_set():
                raise HTTPException(409,"No active job")
            if request.action=="pause":
                job.run.clear()
                job.state["state"]="paused"
            elif request.action=="resume":
                job.run.set()
                job.state["state"]="running"
        return dict(job.state)
