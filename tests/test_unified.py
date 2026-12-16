import gzip
import hashlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from standalone import server, unified


class UnifiedPipelineTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.old_db = server.db
        server.db = Path(self.temp.name) / "test.db"
        self.client = TestClient(server.app)
        self.fake = {"eventID": "evt-cloud-123", "eventTime": "2026-11-30T12:00:00Z",
                     "eventName": "GetUser", "eventSource": "iam.amazonaws.com",
                     "userIdentity": {"type": "IAMUser", "userName": "example"}}
        self.flags = patch.object(unified, "_configured", return_value={
            "synthetic": True, "real": True, "guardian": True})
        self.guardian = patch.object(unified, "_analyze", side_effect=lambda rows: [
            {"status": "informational", "reason": "Baseline", "risk_score": 0, "incident_id": None}
            for _ in rows])
        self.flags.start()
        self.guardian.start()

    def tearDown(self):
        self.guardian.stop()
        self.flags.stop()
        server.db = self.old_db
        self.temp.cleanup()

    def test_synthetic_manifest_sha256_matches_download(self):
        with patch.object(unified, "_fetch_synthetic", return_value=[dict(self.fake)]):
            res = self.client.post("/api/ingest", json={"mode": "synthetic", "count": 5})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["count"], 1)
        ident = res.json()["dataset_id"]
        payload = self.client.get(f"/api/datasets/{ident}/download").content
        manifest = self.client.get(f"/api/datasets/{ident}/manifest").json()
        self.assertEqual(manifest["sha256"], hashlib.sha256(payload).hexdigest())
        self.assertEqual(manifest["origins"], ["synthetic"])
        row = json.loads(payload.splitlines()[0])
        self.assertTrue(row["metadata"]["synthetic"])
        self.assertEqual(row["metadata"]["source_project"], "SynthoSec")
        self.assertEqual(self.client.get("/api/incidents").json(), [])

    def test_real_and_combined_paths(self):
        other = dict(self.fake, eventID="real-event-1")
        with patch.object(unified, "_fetch_synthetic", return_value=[self.fake]), patch.object(
                unified, "_read_real", return_value=([other], [("AWSLogs/one.json.gz", "etag1")], [], False)):
            res = self.client.post("/api/ingest", json={"mode": "both"})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["count"], 2)
        ident = res.json()["dataset_id"]
        records = [json.loads(row) for row in self.client.get(f"/api/datasets/{ident}/download").text.splitlines()]
        self.assertEqual({x["metadata"]["origin"] for x in records}, {"real_aws", "synthetic"})
        self.assertEqual(sum(x["metadata"]["synthetic"] for x in records), 1)
        self.assertEqual(self.client.get("/api/stats").json()["real"], 1)

    def test_rejected_guardian_does_not_store(self):
        with patch.object(unified, "_fetch_synthetic", return_value=[self.fake]), patch.object(
                unified, "_analyze", side_effect=Exception("unavailable")):
            with self.assertRaises(Exception):
                self.client.post("/api/ingest", json={"mode": "synthetic"})
        self.assertEqual(self.client.get("/api/stats").json()["total"], 0)

    def test_deduplicate_repeat_event(self):
        with patch.object(unified, "_fetch_synthetic", return_value=[self.fake]):
            self.client.post("/api/ingest", json={"mode": "synthetic"})
            result = self.client.post("/api/ingest", json={"mode": "synthetic"})
        self.assertEqual(result.json()["count"], 0)
        self.assertEqual(result.json()["duplicates"], 1)
        self.assertEqual(self.client.get("/api/stats").json()["total"], 1)

    def test_same_native_id_can_exist_in_real_and_synthetic_sources(self):
        with patch.object(unified, "_fetch_synthetic", return_value=[self.fake]), patch.object(
                unified, "_read_real", return_value=([dict(self.fake)], [("AWSLogs/mixed.json.gz", "etag3")], [], False)):
            response = self.client.post("/api/ingest", json={"mode": "both"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["count"], 2)
        self.assertEqual(self.client.get("/api/stats").json()["real"], 1)

    def test_redacts_sensitive_fields(self):
        event = dict(self.fake, requestParameters={"password": "test-value",
                                                   "nested": {"sessionToken": "private-value"}})
        result = unified.normalize(event, "real_aws", "ds1")
        self.assertEqual(result["requestParameters"]["password"], "[REDACTED]")
        self.assertEqual(result["requestParameters"]["nested"]["sessionToken"], "[REDACTED]")
        self.assertNotIn("metadata", event)

    def test_cloudtrail_gzip_fixture(self):
        blob = gzip.compress(json.dumps({"Records": [self.fake]}).encode())
        self.assertEqual(unified._decode_cloudtrail(blob, "audit.json.gz")[0]["eventID"], "evt-cloud-123")
        with self.assertRaises(ValueError):
            unified._decode_cloudtrail(json.dumps({"other": []}).encode(), "audit.json")

    def test_cloudtrail_rejects_missing_required_fields(self):
        payload = gzip.compress(json.dumps({"Records": [{"eventName": "GetUser"}]}).encode())
        with self.assertRaises(ValueError):
            unified._decode_cloudtrail(payload, "audit.json.gz")

    def _mock_s3(self, counts):
        """Return a fake S3 client with deterministic CloudTrail objects."""
        objects = {
            f"AWSLogs/file-{i}.json.gz": gzip.compress(json.dumps({"Records": [
                dict(self.fake, eventID=f"real-{i}-{j}") for j in range(count)
            ]}).encode())
            for i, count in enumerate(counts)
        }
        s3 = MagicMock()
        s3.get_paginator.return_value.paginate.return_value = [{"Contents": [
            {"Key": key, "ETag": f"etag-{i}", "Size": len(blob)}
            for i, (key, blob) in enumerate(objects.items())
        ]}]
        s3.get_object.side_effect = lambda Bucket, Key, **kw: {"Body": io.BytesIO(objects[Key])}
        return s3

    def _real_env(self):
        return patch.dict(os.environ, {
            "CLOUDLOOM_MULTIUSER": "false", "AWS_CLOUDTRAIL_BUCKET": "test-bucket",
            "AWS_CLOUDTRAIL_PREFIX": "AWSLogs", "ENABLE_REAL_AWS": "true",
        })

    def _real_ingest(self, max_objects=10):
        response = self.client.post("/api/ingest", json={"mode": "real", "max_objects": max_objects})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_event_limit_is_not_an_error_and_defers_next_object(self):
        s3 = self._mock_s3([455, 60])
        with self._real_env(), patch("boto3.client", return_value=s3):
            first = self._real_ingest()
            self.assertEqual(first["count"], 455)
            self.assertEqual(first["errors"], [])
            self.assertTrue(first["batch_limit_reached"])
            with server.connect() as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM s3_checkpoints").fetchone()[0], 1)
            second = self._real_ingest()
            self.assertEqual(second["count"], 60)
            self.assertFalse(second["batch_limit_reached"])
            self.assertEqual(second["errors"], [])
            third = self._real_ingest()
            self.assertEqual(third["count"], 0)
            self.assertFalse(third["batch_limit_reached"])
        self.assertEqual(self.client.get("/api/stats").json()["real"], 515)

    def test_single_oversized_object_resumes_without_premature_checkpoint(self):
        s3 = self._mock_s3([625, 10])
        with self._real_env(), patch("boto3.client", return_value=s3):
            first = self._real_ingest()
            self.assertEqual(first["count"], 500)
            self.assertTrue(first["batch_limit_reached"])
            self.assertEqual(first["errors"], [])
            with server.connect() as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM s3_checkpoints").fetchone()[0], 0)
            second = self._real_ingest()
            self.assertEqual(second["count"], 135)
            self.assertFalse(second["batch_limit_reached"])
            self.assertEqual(second["errors"], [])
            with server.connect() as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM s3_checkpoints").fetchone()[0], 2)
            self.assertEqual(self._real_ingest()["count"], 0)
        self.assertEqual(self.client.get("/api/stats").json()["real"], 635)

    def test_object_limit_is_also_a_normal_batch_boundary(self):
        with self._real_env(), patch("boto3.client", return_value=self._mock_s3([2, 3])):
            first = self._real_ingest(max_objects=1)
            self.assertTrue(first["batch_limit_reached"])
            self.assertEqual(first["errors"], [])
            self.assertEqual(first["count"], 2)
            second = self._real_ingest(max_objects=1)
            self.assertFalse(second["batch_limit_reached"])
            self.assertEqual(second["count"], 3)

    def test_empty_cloudtrail_object_is_checkpointed(self):
        with self._real_env(), patch("boto3.client", return_value=self._mock_s3([0])):
            self.assertEqual(self._real_ingest()["count"], 0)
            with server.connect() as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM s3_checkpoints").fetchone()[0], 1)

    def test_invalid_real_verdict_does_not_checkpoint_object(self):
        s3 = self._mock_s3([2])
        with self._real_env(), patch("boto3.client", return_value=s3), patch.object(
            unified, "_analyze", return_value=[{"status": "informational"}, {"status": "invalid"}]
        ):
            first = self._real_ingest()
            self.assertEqual(first["count"], 1)
            self.assertEqual(first["failed_count"], 1)
            with server.connect() as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM s3_checkpoints").fetchone()[0], 0)

    def test_aws_profile_failure_returns_structured_http_502(self):
        from botocore.exceptions import ProfileNotFound
        with self._real_env(), patch("boto3.client", side_effect=ProfileNotFound(profile="cloudloom")):
            response = self.client.post("/api/ingest", json={"mode": "real"})
        self.assertEqual(response.status_code, 502, response.text)
        detail = response.json()["detail"]
        self.assertEqual(detail["service"], "aws_s3")
        self.assertEqual(detail["stage"], "aws_client_initialization")
        self.assertEqual(detail["exception_type"], "ProfileNotFound")
        self.assertTrue(detail["correlation_id"])

    def test_missing_real_configuration_is_blocked(self):
        with patch.object(unified, "_configured", return_value={
            "synthetic": True, "real": False, "guardian": True}):
            response = self.client.post("/api/ingest", json={"mode": "real"})
        self.assertEqual(response.status_code, 409)


if __name__ == "__main__":
    unittest.main()

