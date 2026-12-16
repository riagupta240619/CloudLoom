#!/usr/bin/env python3
"""Initialize a fresh hosted-pilot .env without printing credentials."""
import argparse
import os
import re
import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--frontend-origin", required=True)
parser.add_argument("--backend-host", required=True)
args = parser.parse_args()
origin = args.frontend_origin.rstrip("/")
host = args.backend_host
if not re.fullmatch(r"https://[A-Za-z0-9.-]+", origin):
    parser.error("Provide the exact HTTPS frontend origin (no path or port).")
if not re.fullmatch(r"[A-Za-z0-9.-]+\.[A-Za-z]{2,}", host):
    parser.error("Provide a DNS hostname, not an IP address or URL.")
if origin.lower() == "https://" + host.lower():
    parser.error("The frontend and backend must have distinct hostnames.")

values = dict.fromkeys(("BRIDGE_TOKEN", "JWT_SECRET_KEY", "SYNTHOSEC_API_KEY",
                        "CLOUDLOOM_EDGE_TOKEN", "CLOUDLOOM_INVITE_CODE"))
values = {name: secrets.token_hex(32) for name in values}
values.update(CLOUDLOOM_PUBLIC_ORIGIN=origin, CLOUDLOOM_BACKEND_HOST=host,
              ENABLE_REAL_AWS="false", ALLOW_S3_PUBLISH="false",
              CLOUDLOOM_SECURE_COOKIE="true")
out = root / ".env"
try:
    fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    raise SystemExit("Existing .env was not changed. Edit it privately instead.")
with os.fdopen(fd, "w") as file:
    for key, value in values.items():
        file.write(f"{key}={value}\n")
print("Created .env (credentials not printed). Configure Vercel edge token securely.")
