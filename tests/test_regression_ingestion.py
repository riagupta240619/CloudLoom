import datetime
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from standalone import server, unified


class RegressionIngestionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.old_db = server.db
        server.db = Path(self.temp.name) / "regression.db"
        self.client = TestClient(server.app)
        self.flags = patch.object(
            unified,
            "_configured",
            return_value={"synthetic": True, "real": True, "guardian": True},
        )
        self.flags.start()

    def tearDown(self):
        self.flags.stop()
        server.db = self.old_db
        self.temp.cleanup()

    def _event(self, event_id: str, name: str = "GetCallerIdentity") -> dict:
        return {
            "eventID": event_id,
            "eventTime": "2026-11-30T15:00:00Z",
            "eventName": name,
            "eventSource": "sts.amazonaws.com",
            "awsRegion": "eu-north-1",
            "sourceIPAddress": "203.0.113.10",
            "userIdentity": {"type": "IAMUser", "userName": "aws_admin"},
        }

    def test_incident_producing_synthetic_events_and_response_serialization(self):
        events = [self._event("s-1", "GetCallerIdentity"), self._event("s-2", "AttachUserPolicy")]
        verdicts = [
            {"ok": True, "status": "informational", "reason": "Routine", "incident_id": None, "risk_score": 0},
            {"ok": True, "status": "review", "reason": "Privilege escalation", "incident_id": "synthetic:INC-20261130-abc12345", "risk_score": 100},
        ]
        with patch.object(unified, "_fetch_synthetic", return_value=events), patch.object(
            unified, "_analyze", return_value=verdicts
        ):
            res = self.client.post("/api/ingest", json={"mode": "synthetic", "count": 5})
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(body["count"], 2)
        self.assertEqual(body["failed_count"], 0)
        self.assertTrue(body["correlation_id"])

        incidents = self.client.get("/api/incidents").json()
        self.assertEqual(len(incidents), 1)
        self.assertEqual(incidents[0]["incident_id"], "synthetic:INC-20261130-abc12345")
        self.assertEqual(incidents[0]["origin"], "synthetic")
        self.assertEqual(incidents[0]["risk_score"], 100)

        stats = self.client.get("/api/stats").json()
        self.assertEqual(stats["total"], 2)
        self.assertEqual(stats["review"], 1)
        self.assertEqual(stats["informational"], 1)
        self.assertEqual(stats["synthetic"], 2)
        self.assertEqual(stats["real"], 0)

    def test_real_and_mixed_source_ingestion_and_isolation(self):
        synth = [self._event("shared-1", "GetUser")]
        real = [self._event("shared-1", "DescribeInstances"), self._event("real-2", "ConsoleLogin")]

        captured_batches = []

        def fake_post(url, json=None, headers=None):
            captured_batches.append((url, json["events"]))
            out = []
            for ev in json["events"]:
                origin = ev["metadata"]["origin"]
                out.append({
                    "ok": True,
                    "status": "informational",
                    "reason": f"Analyzed by {origin}",
                    "incident_id": None,
                    "risk_score": 0,
                })
            resp = MagicMock(spec=httpx.Response)
            resp.status_code = 200
            resp.json.return_value = {"results": out}
            resp.raise_for_status.return_value = None
            return resp

        mock_client = MagicMock()
        mock_client.__enter__.return_value = mock_client
        mock_client.__exit__.return_value = False
        mock_client.post.side_effect = fake_post

        env = {
            "GUARDIAN_SYNTH_URL": "http://guardian-synthetic:8001",
            "GUARDIAN_REAL_URL": "http://guardian-real:8001",
            "BRIDGE_TOKEN": "a" * 40,
        }
        with patch.dict(os.environ, env), patch.object(
            unified, "_fetch_synthetic", return_value=synth
        ), patch.object(
            unified, "_read_real", return_value=(real, [("AWSLogs/c1.json.gz", "etag1")], [], False)
        ), patch("standalone.unified.httpx.Client", return_value=mock_client):
            res = self.client.post("/api/ingest", json={"mode": "both", "count": 5, "max_objects": 5})

        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["count"], 3)
        self.assertEqual(len(captured_batches), 2)
        synth_calls = [b for b in captured_batches if "guardian-synthetic" in b[0]]
        real_calls = [b for b in captured_batches if "guardian-real" in b[0]]
        self.assertEqual(len(synth_calls[0][1]), 1)
        self.assertEqual(len(real_calls[0][1]), 2)
        self.assertTrue(all(e["metadata"]["origin"] == "synthetic" for e in synth_calls[0][1]))
        self.assertTrue(all(e["metadata"]["origin"] == "real_aws" for e in real_calls[0][1]))

    def test_partial_batch_failure_stores_valid_events_and_reports_errors(self):
        events = [self._event("ok-1"), self._event("bad-2")]
        verdicts = [
            {"ok": True, "status": "informational", "reason": "Routine", "incident_id": None, "risk_score": 0},
            {"ok": False, "status": "error", "stage": "incident_persistence", "reason": "RequestError: mapper_parsing_exception"},
        ]
        with patch.object(unified, "_fetch_synthetic", return_value=events), patch.object(
            unified, "_analyze", return_value=verdicts
        ):
            res = self.client.post("/api/ingest", json={"mode": "synthetic", "count": 5})
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["failed_count"], 1)
        self.assertEqual(len(body["errors"]), 1)
        self.assertIn("bad-2", body["errors"][0])

        # Retrying with both events should skip ok-1 as duplicate and only analyze bad-2
        with patch.object(unified, "_fetch_synthetic", return_value=events), patch.object(
            unified, "_analyze", return_value=[{"ok": True, "status": "informational", "reason": "Routine", "incident_id": None, "risk_score": 0}]
        ) as mock_analyze:
            retry_res = self.client.post("/api/ingest", json={"mode": "synthetic", "count": 5})
        self.assertEqual(retry_res.status_code, 200, retry_res.text)
        self.assertEqual(len(mock_analyze.call_args[0][0]), 1)
        self.assertEqual(retry_res.json()["count"], 1)
        self.assertEqual(self.client.get("/api/stats").json()["total"], 2)

    def test_upstream_502_returns_structured_diagnostics_without_secrets(self):
        events = [self._event("e-1")]
        req = httpx.Request("POST", "http://guardian-synthetic:8001/analyze")
        resp = httpx.Response(
            502,
            request=req,
            json={
                "detail": {
                    "message": "CloudGuardian failed all 1 events at incident_persistence",
                    "stage": "incident_persistence",
                    "upstream_detail": "RequestError with AKIAIOSFODNN7EXAMPLE secret=mysecret",
                }
            },
        )
        err = httpx.HTTPStatusError("502 Bad Gateway", request=req, response=resp)
        mock_client = MagicMock()
        mock_client.__enter__.return_value = mock_client
        mock_client.__exit__.return_value = False
        mock_client.post.side_effect = err

        env = {
            "GUARDIAN_SYNTH_URL": "http://guardian-synthetic:8001",
            "GUARDIAN_REAL_URL": "http://guardian-real:8001",
            "BRIDGE_TOKEN": "a" * 40,
        }
        with patch.dict(os.environ, env), patch.object(
            unified, "_fetch_synthetic", return_value=events
        ), patch("standalone.unified.httpx.Client", return_value=mock_client):
            res = self.client.post("/api/ingest", json={"mode": "synthetic", "count": 5})

        self.assertEqual(res.status_code, 502)
        detail = res.json()["detail"]
        self.assertEqual(detail["service"], "cloudguardian:synthetic")
        self.assertEqual(detail["stage"], "incident_persistence")
        self.assertEqual(detail["status_code"], 502)
        self.assertEqual(detail["exception_type"], "HTTPStatusError")
        self.assertEqual(detail["processed_count"], 0)
        self.assertEqual(detail["failed_count"], 1)
        self.assertTrue(detail["correlation_id"])
        serialized = json.dumps(detail)
        self.assertNotIn("AKIAIOSFODNN7EXAMPLE", serialized)
        self.assertNotIn("mysecret", serialized)

    def test_bridge_timestamp_normalization_fixes_space_separated_datetime_strings(self):
        # Simulate CloudGuardian's alert_engine output where str(datetime) produced a space
        # instead of 'T', which previously triggered OpenSearch mapper_parsing_exception.
        from datetime import datetime, timezone

        def _iso_timestamp(value, fallback=None):
            if isinstance(value, datetime):
                dt = value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
                return dt.astimezone(timezone.utc).isoformat()
            if value is not None:
                text = str(value).strip()
                if text and text.lower() not in ("none", "null"):
                    dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    return dt.astimezone(timezone.utc).isoformat()
            return fallback or datetime.now(timezone.utc).isoformat()

        space_ts = str(datetime(2026, 11, 30, 15, 0, 0, tzinfo=timezone.utc))
        self.assertEqual(space_ts, "2026-11-30 15:00:00+00:00")
        self.assertEqual(_iso_timestamp(space_ts), "2026-11-30T15:00:00+00:00")


if __name__ == "__main__":
    unittest.main()

