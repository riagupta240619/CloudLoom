"""Local, outbound-only dataset handoff to an existing Wazuh agent.

No Wazuh manager credentials are required. Run on the CloudLoom host (or
an authorized local tunnel endpoint), where an enrolled Wazuh agent can read
the resulting files. This is NOT a multi-tenant hosted connector.
"""
from __future__ import annotations

import argparse
import hashlib
import ipaddress
import json
import os
import re
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler

MAX_BYTES = 64 * 1024 * 1024
VALID_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}\Z")
ORIGINS = {"real_aws", "synthetic"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def loopback_url(value: str) -> str:
    parsed = urlsplit(value)
    if (parsed.scheme not in {"http", "https"} or parsed.username or parsed.password
            or parsed.query or parsed.fragment or parsed.path not in {"", "/"}):
        raise ValueError("Use a loopback CloudLoom origin, e.g. http://127.0.0.1:8080")
    if parsed.hostname != "localhost":
        try:
            if not ipaddress.ip_address(parsed.hostname or "").is_loopback:
                raise ValueError
        except ValueError:
            raise ValueError("CloudLoom must be accessed through loopback") from None
    return value.rstrip("/")


def fetch(base: str, path: str) -> bytes:
    # Do not send local telemetry through a system proxy or follow redirects.
    opener = build_opener(ProxyHandler({}), NoRedirect())
    with opener.open(base + path, timeout=30) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Response exceeds connector size limit")
    return data


def dataset_id(value: str) -> str:
    if not isinstance(value, str) or not VALID_ID.fullmatch(value):
        raise ValueError("Invalid dataset identifier")
    return value


def validate_dataset(ident: str, manifest: dict, raw: bytes) -> dict[str, bytes]:
    if manifest.get("dataset_id") != ident:
        raise ValueError("Dataset identifier mismatch")
    if hashlib.sha256(raw).hexdigest() != manifest.get("sha256"):
        raise ValueError("Dataset checksum mismatch; retry later")
    lines = raw.splitlines(keepends=True)
    if len(lines) != manifest.get("event_count"):
        raise ValueError("Dataset event count mismatch")
    result = {origin: bytearray() for origin in ORIGINS}
    for line in lines:
        event = json.loads(line)
        if not isinstance(event, dict) or not isinstance(event.get("metadata"), dict):
            raise ValueError("Missing event provenance")
        meta = event["metadata"]
        origin = meta.get("origin")
        if origin not in ORIGINS or not event.get("eventID"):
            raise ValueError("Unrecognized event origin or missing event ID")
        if meta.get("synthetic") is not (origin == "synthetic"):
            raise ValueError("Inconsistent synthetic provenance")
        result[origin].extend(line.rstrip(b"\r\n") + b"\n")
    return {origin: bytes(data) for origin, data in result.items()}


def publish_once(directory: Path, ident: str, data: bytes) -> bool:
    """Publish a complete immutable file; repeated pulls do not append duplicates."""
    directory.mkdir(mode=0o750, parents=True, exist_ok=True)
    destination = directory / (dataset_id(ident) + ".jsonl")
    if destination.exists():
        if destination.read_bytes() != data:
            raise ValueError("Previously published dataset changed; review before replay")
        return False
    fd, name = tempfile.mkstemp(prefix=".cloudloom-", suffix=".tmp", dir=directory)
    try:
        with os.fdopen(fd, "wb") as output:
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
        # Same-directory hard link is atomic and cannot replace an existing file.
        try:
            os.link(name, destination)
        except FileExistsError:
            if destination.read_bytes() != data:
                raise ValueError("Conflicting published dataset") from None
            return False
        return True
    finally:
        Path(name).unlink(missing_ok=True)


def sync(base: str, spool: Path, origins: set[str], only: str | None = None,
         getter=fetch) -> dict[str, int]:
    base = loopback_url(base)
    if not origins or not origins <= ORIGINS:
        raise ValueError("Unsupported origin selection")
    if only:
        ids = [dataset_id(only)]
    else:
        listing = json.loads(getter(base, "/api/datasets"))
        if not isinstance(listing, list):
            raise ValueError("Invalid dataset list")
        if len(listing) >= 200:
            print("Notice: catalogue lists at most 200 recent datasets; use --dataset for older IDs.",
                  file=sys.stderr)
        ids = [dataset_id(item["dataset_id"]) for item in reversed(listing)]
    counts = {"published_files": 0, "existing_files": 0, "datasets": len(ids)}
    for ident in ids:
        path = "/api/datasets/" + quote(ident, safe="")
        manifest = json.loads(getter(base, path + "/manifest"))
        raw = getter(base, path + "/download?format=jsonl")
        grouped = validate_dataset(ident, manifest, raw)
        for origin in sorted(origins):
            if grouped[origin]:
                created = publish_once(spool / origin, ident, grouped[origin])
                counts["published_files" if created else "existing_files"] += 1
    return counts


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8080")
    parser.add_argument("--spool", required=True, type=Path)
    parser.add_argument("--origin", choices=["real_aws", "synthetic", "both"], default="real_aws")
    parser.add_argument("--dataset", help="Only deliver this dataset ID")
    parser.add_argument("--interval", type=int, default=0, help="Poll every N seconds; 0 runs once")
    args = parser.parse_args()
    if args.interval != 0 and args.interval < 60:
        parser.error("Use 0 or a polling interval of at least 60 seconds")
    origins = ORIGINS if args.origin == "both" else {args.origin}
    while True:
        try:
            print(json.dumps(sync(args.url, args.spool, origins, args.dataset)), flush=True)
        except (OSError, ValueError, KeyError, TypeError) as exc:
            # Avoid printing event payloads or request details.
            print("CloudLoom delivery failed: " + type(exc).__name__, file=sys.stderr, flush=True)
            if not args.interval:
                return 1
        if not args.interval:
            return 0
        time.sleep(args.interval)


if __name__ == "__main__":
    raise SystemExit(main())
