"""Optional SMTP-backed account verification and password recovery."""
import logging
import os
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage
from typing import Literal
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from . import accounts

router=APIRouter(prefix="/api/account")
log=logging.getLogger("cloudloom.account_email")


def required():
    return os.getenv("CLOUDLOOM_REQUIRE_VERIFIED_EMAIL","false").lower()=="true"


def available():
    return bool(os.getenv("CLOUDLOOM_SMTP_HOST") and os.getenv("CLOUDLOOM_SMTP_FROM"))


def verified(owner):
    with accounts.registry() as conn:
        return conn.execute("SELECT 1 FROM verified_email WHERE owner=?",(owner,)).fetchone() is not None


def send_code(email,code,purpose):
    msg=EmailMessage()
    msg["From"]=os.environ["CLOUDLOOM_SMTP_FROM"]
    msg["To"]=email
    msg["Subject"]="CloudLoom account verification" if purpose=="verify" else "CloudLoom password reset"
    msg.set_content("Enter this one-time code in CloudLoom:\n\n"+code+"\n\nThe code expires in 15 minutes. If you did not request it, ignore this email.")
    with smtplib.SMTP(os.environ["CLOUDLOOM_SMTP_HOST"],int(os.getenv("CLOUDLOOM_SMTP_PORT","587")),timeout=10) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        if os.getenv("CLOUDLOOM_SMTP_USER"):
            smtp.login(os.environ["CLOUDLOOM_SMTP_USER"],os.environ.get("CLOUDLOOM_SMTP_PASSWORD",""))
        smtp.send_message(msg)


def issue(owner,email,purpose):
    code=secrets.token_urlsafe(24)
    with accounts.registry() as conn:
        conn.execute("DELETE FROM email_codes WHERE expires<=? OR (owner=? AND purpose=?)",(int(time.time()),owner,purpose))
        conn.execute("INSERT INTO email_codes VALUES(?,?,?,?)",(accounts.digest(code),owner,purpose,int(time.time())+900))
    try:
        send_code(email,code,purpose)
    except Exception:
        # Do not disclose recipients, codes, credentials, or account existence.
        log.warning("Account email delivery failed; check SMTP configuration")


class EmailRequest(BaseModel):
    email: str = Field(min_length=3,max_length=254)


class CodeRequest(EmailRequest):
    code: str = Field(min_length=20,max_length=128)


class ResetRequest(CodeRequest):
    password: str = Field(min_length=12,max_length=128)


def _rate(request,purpose,email):
    ip=request.client.host if request.client else "unknown"
    accounts.rate_limit("email:"+purpose+":"+ip)
    accounts.rate_limit("email:"+purpose+":"+accounts.digest(email))


@router.post("/email/request/{purpose}")
def request_code(purpose: Literal["verify","reset"],body: EmailRequest,request: Request):
    accounts.require_enabled()
    if not available():
        raise HTTPException(409,"Account email is not configured by the operator")
    email=accounts.email_address(body.email)
    _rate(request,purpose,email)
    with accounts.registry() as conn:
        row=conn.execute("SELECT id FROM users WHERE email=?",(email,)).fetchone()
    if row and ((purpose=="verify" and not verified(row["id"])) or (purpose=="reset" and verified(row["id"]))):
        issue(row["id"],email,purpose)
    return {"ok":True,"message":"If eligible, a code will be sent to the email address."}


def _consume(conn,email,code,purpose):
    row=conn.execute("""SELECT users.id FROM users JOIN email_codes c ON c.owner=users.id
        WHERE users.email=? AND c.digest=? AND c.purpose=? AND c.expires>?""",
        (email,accounts.digest(code),purpose,int(time.time()))).fetchone()
    if not row:
        raise HTTPException(400,"Invalid or expired code")
    conn.execute("DELETE FROM email_codes WHERE owner=? AND purpose=?",(row["id"],purpose))
    return row["id"]


@router.post("/email/verify")
def verify(body: CodeRequest,request: Request):
    accounts.require_enabled()
    email=accounts.email_address(body.email)
    _rate(request,"verify-code",email)
    with accounts.registry() as conn:
        conn.execute("BEGIN IMMEDIATE")
        owner=_consume(conn,email,body.code,"verify")
        conn.execute("INSERT OR IGNORE INTO verified_email VALUES(?)",(owner,))
    return {"ok":True}


@router.post("/email/reset")
def reset(body: ResetRequest,request: Request):
    accounts.require_enabled()
    email=accounts.email_address(body.email)
    _rate(request,"reset-code",email)
    hashed=accounts.password_hash(body.password)
    with accounts.registry() as conn:
        conn.execute("BEGIN IMMEDIATE")
        owner=_consume(conn,email,body.code,"reset")
        if not conn.execute("SELECT 1 FROM verified_email WHERE owner=?",(owner,)).fetchone():
            raise HTTPException(400,"Invalid or expired code")
        conn.execute("UPDATE users SET password=? WHERE id=?",(hashed,owner))
        conn.execute("DELETE FROM sessions WHERE owner=?",(owner,))
    return {"ok":True}
