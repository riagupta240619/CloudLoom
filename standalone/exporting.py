"""Shared JSONL / JSON / CSV rendering for CloudLoom exports."""
from __future__ import annotations

import csv
import io
import json
from typing import Iterable, Literal

from fastapi import HTTPException
from fastapi.responses import Response

ExportFormat = Literal["jsonl", "json", "csv"]
ORIGINS = ("synthetic", "real_aws", "cloudloom")

CSV_COLUMNS = (
    "eventID", "eventTime", "eventName", "eventSource", "provider", "origin", "synthetic",
    "dataset_id", "status", "reason", "risk_score", "incident_id", "userType", "userName",
    "sourceIPAddress", "awsRegion", "errorCode",
)
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _cell(value: object) -> str:
    """Stringify a CSV cell and neutralise spreadsheet formula injection."""
    if value is None:
        return ""
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False) \
        if isinstance(value, (dict, list)) else str(value)
    return "'" + text if text.startswith(_FORMULA_PREFIXES) else text


def csv_row(event: dict, status: str | None, reason: str | None) -> list[str]:
    meta = event.get("metadata") if isinstance(event.get("metadata"), dict) else {}
    guardian = meta.get("guardian") if isinstance(meta.get("guardian"), dict) else {}
    identity = event.get("userIdentity") if isinstance(event.get("userIdentity"), dict) else {}
    values = {
        "eventID": event.get("eventID"), "eventTime": event.get("eventTime"),
        "eventName": event.get("eventName"), "eventSource": event.get("eventSource"),
        "provider": event.get("provider"), "origin": meta.get("origin"),
        "synthetic": meta.get("synthetic"), "dataset_id": meta.get("dataset_id"),
        "status": status, "reason": reason,
        "risk_score": guardian.get("risk_score"), "incident_id": guardian.get("incident_id"),
        "userType": identity.get("type"),
        "userName": identity.get("userName") or identity.get("arn") or identity.get("principalId"),
        "sourceIPAddress": event.get("sourceIPAddress"),
        "awsRegion": event.get("awsRegion") or event.get("region"),
        "errorCode": event.get("errorCode"),
    }
    return [_cell(values[column]) for column in CSV_COLUMNS]


def render(rows: Iterable[tuple[dict, str | None, str | None]], fmt: str, filename: str) -> Response:
    """Render (event, status, reason) rows. JSONL/JSON keep the exact event payloads."""
    rows = list(rows)
    if fmt == "jsonl":
        body = "".join(json.dumps(e, ensure_ascii=False, separators=(",", ":")) + "\n" for e, _, _ in rows)
        media = "application/x-ndjson"
    elif fmt == "json":
        body = json.dumps([e for e, _, _ in rows], ensure_ascii=False, indent=2)
        media = "application/json"
    elif fmt == "csv":
        buffer = io.StringIO()
        writer = csv.writer(buffer, lineterminator="\n")
        writer.writerow(CSV_COLUMNS)
        writer.writerows(csv_row(e, s, r) for e, s, r in rows)
        body = buffer.getvalue()
        media = "text/csv; charset=utf-8"
    else:
        raise HTTPException(400, "Unsupported export format; use jsonl, json or csv")
    return Response(content=body, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="{filename}.{fmt}"'})


def validate_origin(origin: str | None) -> str | None:
    if origin in (None, "", "all"):
        return None
    if origin not in ORIGINS:
        raise HTTPException(400, "origin must be one of synthetic, real_aws, cloudloom or all")
    return origin
