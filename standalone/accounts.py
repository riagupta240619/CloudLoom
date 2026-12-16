"""Optional personal-workspace mode. The legacy single-installation mode stays separate."""
from __future__ import annotations
import contextvars
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

workspace = contextvars.ContextVar("workspace", default="")
COOKIE = "cloudloom_session"
router = APIRouter(prefix="/api/account", tags=["Accounts"])
ID = re.compile(r"[a-f0-9]{32}\Z")
EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+\Z")


def enabled():
    return os.getenv("CLOUDLOOM_MULTIUSER", "").lower() == "true"


def hosted_pilot():
    return os.getenv("CLOUDLOOM_HOSTED_PILOT", "").lower() == "true"


def invite_required():
    return bool(os.getenv("CLOUDLOOM_INVITE_CODE", ""))


def validate_hosted_pilot():
    if not hosted_pilot():
        return
    origin = os.getenv("CLOUDLOOM_PUBLIC_ORIGIN", "")
    if (not enabled() or os.getenv("CLOUDLOOM_SECURE_COOKIE", "").lower() != "true"
            or not re.fullmatch(r"https://[A-Za-z0-9.-]+", origin)
            or len(os.getenv("CLOUDLOOM_EDGE_TOKEN", "")) < 32
            or len(os.getenv("CLOUDLOOM_INVITE_CODE", "")) < 32):
        raise RuntimeError("Hosted pilot requires personal mode, HTTPS origin, secure cookies, an edge token and a registration invite")


def root():
    return Path(os.getenv("CLOUDLOOM_DB", "output/cloudloom.db")).parent / "workspaces"


@contextmanager
def registry():
    root().mkdir(mode=0o700, parents=True, exist_ok=True)
    conn = sqlite3.connect(root() / "accounts.db", timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, external_id TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS aws (owner TEXT PRIMARY KEY, role TEXT NOT NULL, region TEXT NOT NULL, bucket TEXT NOT NULL, prefix TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS connectors (digest TEXT PRIMARY KEY, owner TEXT NOT NULL, origin TEXT NOT NULL, created INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, since INTEGER NOT NULL, n INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS staged_deliveries (owner TEXT NOT NULL, origin TEXT NOT NULL, dataset TEXT NOT NULL, sha256 TEXT NOT NULL, count INTEGER NOT NULL, staged_at INTEGER NOT NULL, PRIMARY KEY(owner,origin,dataset));
        CREATE TABLE IF NOT EXISTS verified_email (owner TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS email_codes (digest TEXT PRIMARY KEY, owner TEXT NOT NULL, purpose TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS jobs (owner TEXT PRIMARY KEY, state TEXT NOT NULL, payload TEXT NOT NULL, interval INTEGER NOT NULL, due INTEGER NOT NULL, runs INTEGER NOT NULL, lease_until INTEGER NOT NULL, claim TEXT NOT NULL, last_run INTEGER, last_result TEXT, last_error TEXT);
        """)
        with conn:
            yield conn
    finally:
        conn.close()


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    value = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**15, r=8, p=1, maxmem=64*1024*1024)
    return salt + ":" + value.hex()


def user_id():
    value = workspace.get()
    if not ID.fullmatch(value):
        raise HTTPException(401, "Workspace authentication required")
    return value


def db_path(default):
    if not enabled():
        return default
    return root() / user_id() / "catalogue.db"


def lookup_session(token):
    if not token or len(token) > 128:
        return None
    with registry() as conn:
        return conn.execute("SELECT users.id,users.email,users.external_id FROM sessions JOIN users ON users.id=sessions.owner WHERE digest=? AND expires>?", (digest(token), int(time.time()))).fetchone()


def rate_limit(key):
    now = int(time.time())
    with registry() as conn:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM attempts WHERE since<?", (now-900,))
        row = conn.execute("SELECT n FROM attempts WHERE key=?", (key,)).fetchone()
        if row and row["n"] >= 12:
            raise HTTPException(429, "Too many attempts; try again later")
        conn.execute("INSERT INTO attempts VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET n=n+1", (key, now))


def issue_session(response, owner):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    with registry() as conn:
        conn.execute("DELETE FROM sessions WHERE expires<=?", (now,))
        conn.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), owner, now+86400))
    response.set_cookie(COOKIE, token, httponly=True, secure=os.getenv("CLOUDLOOM_SECURE_COOKIE","true").lower() == "true", samesite="strict", max_age=86400, path="/")


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)
    invite_code: str | None = Field(default=None, max_length=256)


def email_address(value):
    email = value.strip().lower()
    if not EMAIL.fullmatch(email):
        raise HTTPException(400, "Invalid email address")
    return email


def require_enabled():
    if not enabled():
        raise HTTPException(409, "Personal workspaces are disabled")


@router.get("/mode")
def mode():
    from . import account_email
    return {"multiuser": enabled(),"email_available":account_email.available(),"verification_required":account_email.required(),"invite_required":invite_required()}


@router.post("/register")
def register(body: Credentials, request: Request, response: Response):
    require_enabled()
    from . import account_email
    if account_email.required() and not account_email.available():
        raise HTTPException(503,"Required account email is not configured")
    rate_limit("register:" + (request.client.host if request.client else "unknown"))
    invitation = os.getenv("CLOUDLOOM_INVITE_CODE", "")
    if invitation and not hmac.compare_digest((body.invite_code or "").encode(), invitation.encode()):
        raise HTTPException(403, "A valid registration invitation is required")
    email = email_address(body.email)
    owner = uuid.uuid4().hex
    hashed = password_hash(body.password)
    with registry() as conn:
        try:
            conn.execute("INSERT INTO users VALUES(?,?,?,?)", (owner,email,hashed,secrets.token_hex(32)))
        except sqlite3.IntegrityError:
            raise HTTPException(409,"Unable to register this account") from None
    if account_email.available():
        account_email.issue(owner,email,"verify")
    if account_email.required():
        return {"email":email,"verification_required":True}
    issue_session(response, owner)
    return {"email":email,"verification_required":False}


@router.post("/login")
def login(body: Credentials, request: Request, response: Response):
    require_enabled()
    email = email_address(body.email)
    rate_limit("login:" + (request.client.host if request.client else "unknown") + ":" + digest(email))
    with registry() as conn:
        row = conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    stored = row["password"] if row else "0"*32 + ":" + "0"*128
    candidate = password_hash(body.password, stored.split(":")[0])
    if not row or not hmac.compare_digest(candidate,stored):
        raise HTTPException(401,"Invalid email or password")
    from . import account_email
    if account_email.required() and not account_email.verified(row["id"]):
        raise HTTPException(403,"Verify your email before signing in")
    issue_session(response,row["id"])
    return {"email":email}


@router.get("/me")
def me():
    with registry() as conn:
        row = conn.execute("SELECT email,external_id FROM users WHERE id=?", (user_id(),)).fetchone()
    from . import account_email
    return {**dict(row),"email_verified":account_email.verified(user_id())}


@router.post("/logout")
def logout(request: Request,response: Response):
    token = request.cookies.get(COOKIE, "")
    if token:
        with registry() as conn:
            conn.execute("DELETE FROM sessions WHERE digest=?", (digest(token),))
    response.delete_cookie(COOKIE,path="/")
    return {"ok":True}


def aws_config():
    if not enabled() or os.getenv("CLOUDLOOM_SYNTHETIC_ONLY", "").lower() == "true":
        return None
    with registry() as conn:
        row = conn.execute("SELECT aws.*,users.external_id FROM aws JOIN users ON users.id=aws.owner WHERE owner=?", (user_id(),)).fetchone()
    return dict(row) if row else None


class AwsConnection(BaseModel):
    role: str = Field(max_length=2048, pattern=r"^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@_/-]+$")
    region: str = Field(pattern=r"^[a-z]{2}(?:-[a-z]+)+-[0-9]+$")
    bucket: str = Field(min_length=3,max_length=63,pattern=r"^[a-z0-9][a-z0-9.-]*[a-z0-9]$")
    prefix: str = Field(min_length=1,max_length=512)


def aws_client(config):
    if os.getenv("CLOUDLOOM_SYNTHETIC_ONLY", "").lower() == "true":
        raise HTTPException(403, "Real AWS access is disabled in this temporary synthetic-only pilot")
    import boto3
    import json
    from botocore.config import Config
    options = Config(connect_timeout=5, read_timeout=20, retries={"max_attempts":2})
    # The host identity must be operator-controlled. Never use a user's keys.
    try:
        sts = boto3.client("sts",region_name=config["region"],config=options)
        account=config["role"].split(":")[4]
        bucket=config["bucket"]
        prefix=config["prefix"].strip("/")
        policy={"Version":"2012-10-17","Statement":[
            {"Effect":"Allow","Action":"s3:ListBucket","Resource":"arn:aws:s3:::"+bucket,"Condition":{"StringLike":{"s3:prefix":[prefix,prefix+"/*"]}}},
            {"Effect":"Allow","Action":"s3:GetObject","Resource":"arn:aws:s3:::"+bucket+"/"+prefix+"/*"},
            {"Effect":"Allow","Action":"kms:Decrypt","Resource":"arn:aws:kms:"+config["region"]+":"+account+":key/*","Condition":{"StringEquals":{"kms:ViaService":"s3."+config["region"]+".amazonaws.com"}}}
        ]}
        assumed = sts.assume_role(RoleArn=config["role"], RoleSessionName="cloudloom-read",ExternalId=config["external_id"],DurationSeconds=900,Policy=json.dumps(policy,separators=(",",":")))
        cred = assumed["Credentials"]
        return boto3.client("s3",region_name=config["region"],config=options,aws_access_key_id=cred["AccessKeyId"],aws_secret_access_key=cred["SecretAccessKey"],aws_session_token=cred["SessionToken"])
    except Exception:
        raise HTTPException(502,"Unable to assume the configured AWS role") from None


@router.get("/aws")
def get_aws():
    return {"connection":aws_config(),"external_id":me()["external_id"]}


@router.put("/aws")
def put_aws(body: AwsConnection):
    require_enabled()
    config = body.model_dump()
    config["prefix"] = config["prefix"].strip("/")
    account = config["role"].split(":")[4]
    if config["prefix"] != f"AWSLogs/{account}/CloudTrail":
        raise HTTPException(400,"Use AWSLogs/<role account ID>/CloudTrail")
    config["external_id"] = me()["external_id"]
    s3 = aws_client(config)
    try:
        s3.list_objects_v2(Bucket=config["bucket"],Prefix=config["prefix"]+"/",MaxKeys=1,ExpectedBucketOwner=account)
    except Exception:
        raise HTTPException(502,"Unable to list the authorized CloudTrail prefix") from None
    with registry() as conn:
        conn.execute("INSERT INTO aws VALUES(?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET role=excluded.role,region=excluded.region,bucket=excluded.bucket,prefix=excluded.prefix", (user_id(),config["role"],config["region"],config["bucket"],config["prefix"]))
    return {"configured":True}


@router.delete("/aws")
def delete_aws():
    with registry() as conn:
        conn.execute("DELETE FROM aws WHERE owner=?", (user_id(),))
    return {"ok":True}


class ConnectorRequest(BaseModel):
    origin: Literal["real_aws","synthetic"] = "real_aws"


@router.post("/wazuh")
def create_connector(body: ConnectorRequest):
    require_enabled()
    token = secrets.token_urlsafe(32)
    with registry() as conn:
        conn.execute("DELETE FROM connectors WHERE owner=? AND origin=?", (user_id(),body.origin))
        conn.execute("INSERT INTO connectors VALUES(?,?,?,?)", (digest(token),user_id(),body.origin,int(time.time())))
    return {"token":token,"origin":body.origin}


@router.get("/wazuh")
def connectors():
    with registry() as conn:
        return [dict(row) for row in conn.execute("SELECT c.origin,c.created,(SELECT COUNT(*) FROM staged_deliveries d WHERE d.owner=c.owner AND d.origin=c.origin) AS staged_datasets,(SELECT COALESCE(SUM(d.count),0) FROM staged_deliveries d WHERE d.owner=c.owner AND d.origin=c.origin) AS staged_events,(SELECT MAX(d.staged_at) FROM staged_deliveries d WHERE d.owner=c.owner AND d.origin=c.origin) AS last_staged FROM connectors c WHERE c.owner=?", (user_id(),))]


@router.delete("/wazuh/{origin}")
def revoke_connector(origin: Literal["real_aws","synthetic"]):
    with registry() as conn:
        conn.execute("DELETE FROM connectors WHERE owner=? AND origin=?", (user_id(),origin))
    return {"ok":True}


def connector_identity(request):
    auth = request.headers.get("authorization","")
    if not auth.startswith("Bearer ") or len(auth)>128:
        return None
    with registry() as conn:
        return conn.execute("SELECT owner,origin FROM connectors WHERE digest=?", (digest(auth[7:]),)).fetchone()


def install(app):
    validate_hosted_pilot()
    @app.middleware("http")
    async def account_boundary(request, call_next):
        path = request.url.path
        if hosted_pilot() and (path == "/api" or path.startswith("/api/")):
            expected = os.getenv("CLOUDLOOM_EDGE_TOKEN", "")
            supplied = request.headers.get("x-cloudloom-edge-token", "")
            if not expected or not hmac.compare_digest(supplied.encode(), expected.encode()):
                return JSONResponse({"detail":"Gateway authentication required"}, 403, headers={"Cache-Control":"no-store"})
        if not enabled():
            if request.url.path.startswith("/api/account") and request.url.path != "/api/account/mode" or request.url.path.startswith("/api/connector/"):
                return JSONResponse({"detail":"Personal workspaces are disabled"},409)
            return await call_next(request)
        path = request.url.path
        if not (path.startswith("/api/") or path == "/api"):
            return await call_next(request)
        connector_write = path.startswith("/api/connector/datasets/") and path.endswith("/staged") and request.method == "POST"
        if request.method not in ("GET","HEAD","OPTIONS") and not connector_write:
            expected = os.getenv("CLOUDLOOM_PUBLIC_ORIGIN", "http://localhost:8080").rstrip("/")
            if request.headers.get("origin") != expected:
                return JSONResponse({"detail":"Invalid request origin"},403)
        if path in ("/api/account/mode","/api/account/register","/api/account/login","/api/account/email/request/verify","/api/account/email/request/reset","/api/account/email/verify","/api/account/email/reset"):
            result = await call_next(request)
            result.headers["Cache-Control"] = "no-store"
            return result
        if path.startswith("/api/connector/"):
            identity = connector_identity(request)
            if not identity or (request.method != "GET" and not connector_write):
                return JSONResponse({"detail":"Unauthorized connector"},401)
            owner = identity["owner"]
            request.state.connector_origin = identity["origin"]
        else:
            identity = lookup_session(request.cookies.get(COOKIE,""))
            if not identity:
                return JSONResponse({"detail":"Authentication required"},401)
            owner = identity["id"]
        from . import account_email
        if account_email.required() and not account_email.verified(owner):
            return JSONResponse({"detail":"Email verification required"},403)
        token = workspace.set(owner)
        try:
            result = await call_next(request)
            result.headers["Cache-Control"] = "no-store"
            return result
        finally:
            workspace.reset(token)
    app.include_router(router)
    from .account_email import router as email_router
    app.include_router(email_router)
