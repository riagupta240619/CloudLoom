"""Regression tests: catalogue/OpenSearch consistency, exports and scheduler controls."""
import csv
import io
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from standalone import server, unified

ENV = {
    "GUARDIAN_SYNTH_URL": "http://guardian-synthetic:8001",
    "GUARDIAN_REAL_URL": "http://guardian-real:8001",
    "BRIDGE_TOKEN": "b" * 40,
}


def _event(event_id, name="GetCallerIdentity", **extra):
    base = {
        "eventID": event_id, "eventTime": "2026-11-30T15:00:00Z", "eventName": name,
        "eventSource": "sts.amazonaws.com", "awsRegion": "eu-north-1",
        "sourceIPAddress": "203.0.113.10",
        "userIdentity": {"type": "IAMUser", "userName": "aws_admin"},
    }
    base.update(extra)
    return base


def _ok(status="informational", incident=None, risk=0):
    return {"ok": True, "status": status, "reason": "Analyzed", "incident_id": incident, "risk_score": risk}


def _response(payload, status=200, url="http://guardian-synthetic:8001/analyze"):
    return httpx.Response(status, json=payload, request=httpx.Request("POST", url))


class _Base(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.old_db = server.db
        server.db = Path(self.temp.name) / "test.db"
        self.client = TestClient(server.app)
        self.flags = patch.object(unified, "_configured",
                                  return_value={"synthetic": True, "real": True, "guardian": True})
        self.flags.start()
        self.env = patch.dict(os.environ, ENV)
        self.env.start()

    def tearDown(self):
        self.env.stop()
        self.flags.stop()
        server.db = self.old_db
        self.temp.cleanup()

    def _mock_client(self, post=None, get=None):
        client = MagicMock()
        client.__enter__.return_value = client
        client.__exit__.return_value = False
        if post:
            client.post.side_effect = post
        if get:
            client.get.side_effect = get
        return patch("standalone.unified.httpx.Client", return_value=client)


class CatalogueConsistencyTests(_Base):
    def test_event_persisted_before_incident_failure_is_catalogued(self):
        """Root cause of the 124 vs 125 discrepancy: OpenSearch held an event
        whose incident write failed, while CloudLoom skipped it."""
        events = [_event("ok-1"), _event("half-2", "AttachUserPolicy")]
        verdicts = [_ok(), {"ok": False, "status": "error", "stage": "incident_persistence",
                            "reason": "RequestError: mapper_parsing_exception", "event_persisted": True,
                            "verdict_status": "review", "incident_id": "synthetic:INC-1", "risk_score": 90}]
        with patch.object(unified, "_fetch_synthetic", return_value=events), \
                patch.object(unified, "_analyze", return_value=verdicts):
            body = self.client.post("/api/ingest", json={"mode": "synthetic", "count": 5}).json()
        self.assertEqual(body["count"], 2)
        self.assertEqual(body["failed_count"], 0)
        self.assertEqual(body["persisted_with_warnings"], 1)
        self.assertIn("Stored half-2 with warning", body["errors"][0])
        stats = self.client.get("/api/stats").json()
        self.assertEqual((stats["total"], stats["review"]), (2, 1))
        stored = [e for e in self.client.get("/api/events").json() if e["event"]["eventID"] == "half-2"][0]
        self.assertIn("warning", stored["event"]["metadata"]["guardian"])

    def test_later_chunk_failure_keeps_already_persisted_verdicts(self):
        events = [unified.normalize(_event(f"s-{i}"), "synthetic", "cl-x") for i in range(45)]
        calls = []

        def post(url, json=None, headers=None):
            calls.append(len(json["events"]))
            if len(calls) == 1:
                return _response({"results": [_ok() for _ in json["events"]]})
            raise httpx.ConnectError("guardian restarted")

        with self._mock_client(post=post):
            results = unified._analyze(events)
        self.assertEqual(calls, [40, 5])
        self.assertTrue(all(r["ok"] for r in results[:40]))
        self.assertTrue(all(r["ok"] is False for r in results[40:]))

    def test_total_failure_still_returns_structured_502(self):
        events = [unified.normalize(_event("only"), "synthetic", "cl-x")]

        def post(url, json=None, headers=None):
            raise httpx.ConnectError("down")

        with self._mock_client(post=post):
            with self.assertRaises(unified.HTTPException) as ctx:
                unified._analyze(events)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertEqual(ctx.exception.detail["failed_count"], 1)
        self.assertEqual(ctx.exception.detail["service"], "cloudguardian:synthetic")

    def _seed(self):
        with patch.object(unified, "_fetch_synthetic", return_value=[_event("a"), _event("b")]), \
                patch.object(unified, "_analyze", return_value=[_ok(), _ok()]):
            return self.client.post("/api/ingest", json={"mode": "synthetic", "count": 5}).json()

    def test_reconciliation_reports_and_recovers_orphans_without_deleting(self):
        dataset = self._seed()["dataset_id"]
        orphan_raw = unified.normalize(_event("c", "CreateUser"), "synthetic", dataset)
        inventories = {"guardian-synthetic": ["synthetic:a", "synthetic:b", "synthetic:c"],
                       "guardian-real": []}

        def get(url, headers=None):
            host = url.split("//")[1].split(":")[0]
            return _response({"ids": inventories[host]}, url=url)

        def post(url, json=None, headers=None):
            self.assertEqual(json["ids"], ["synthetic:c"])
            return _response({"documents": [{"event_id": "synthetic:c", "raw_log": orphan_raw,
                                             "is_incident": True, "incident_id": "synthetic:INC-9",
                                             "risk_score": 80, "xdr_assessment": "Suspicious"}]}, url=url)

        with self._mock_client(post=post, get=get):
            report = self.client.get("/api/reconciliation").json()
            self.assertFalse(report["consistent"])
            self.assertEqual(report["sources"]["synthetic"]["missing_from_catalogue"], 1)
            self.assertEqual(report["catalogue_total"], 2)
            self.assertEqual(report["opensearch_total"], 3)
            recovered = self.client.post("/api/reconciliation/recover").json()
            inventories["guardian-synthetic"] = ["synthetic:a", "synthetic:b", "synthetic:c"]
        self.assertEqual(recovered["recovered"], 1)
        self.assertTrue(recovered["after"]["consistent"])
        stats = self.client.get("/api/stats").json()
        self.assertEqual((stats["total"], stats["review"]), (3, 1))
        datasets = {d["dataset_id"]: d for d in self.client.get("/api/datasets").json()}
        self.assertEqual(datasets[dataset]["count"], 3)
        incidents = self.client.get("/api/incidents").json()
        self.assertEqual(incidents[0]["incident_id"], "synthetic:INC-9")

    def test_recovery_reads_mapping_safe_raw_log_json(self):
        self._seed()
        full = unified.normalize(_event("d", "PutBucketPolicy",
                                        requestParameters={"bucketPolicy": {"Statement": [{"Principal": "*"}]}}),
                                 "synthetic", "cl-new")

        def get(url, headers=None):
            ids = ["synthetic:a", "synthetic:b", "synthetic:d"] if "synthetic" in url else []
            return _response({"ids": ids}, url=url)

        def post(url, json=None, headers=None):
            return _response({"documents": [{
                "event_id": "synthetic:d", "is_incident": False, "risk_score": 0,
                "raw_log": {"eventID": "d", "metadata": {"origin": "synthetic"}},
                "raw_log_json": __import__("json").dumps(full)}]}, url=url)

        with self._mock_client(post=post, get=get):
            result = self.client.post("/api/reconciliation/recover").json()
        self.assertEqual(result["recovered"], 1)
        stored = [e for e in self.client.get("/api/events").json() if e["event"]["eventID"] == "d"][0]
        self.assertEqual(stored["event"]["requestParameters"]["bucketPolicy"]["Statement"][0]["Principal"], "*")
        datasets = {d["dataset_id"]: d for d in self.client.get("/api/datasets").json()}
        self.assertTrue(datasets["cl-new"]["recovered"])
        self.assertEqual(datasets["cl-new"]["mode"], "synthetic")

    def test_reconciliation_rejects_cross_source_documents(self):
        self._seed()
        real_doc = unified.normalize(_event("c"), "real_aws", "cl-x")

        def get(url, headers=None):
            ids = ["synthetic:a", "synthetic:b", "synthetic:c"] if "synthetic" in url else []
            return _response({"ids": ids}, url=url)

        def post(url, json=None, headers=None):
            return _response({"documents": [{"event_id": "synthetic:c", "raw_log": real_doc}]}, url=url)

        with self._mock_client(post=post, get=get):
            result = self.client.post("/api/reconciliation/recover").json()
        self.assertEqual(result["recovered"], 0)
        self.assertEqual(result["unrecoverable"], 1)
        self.assertEqual(self.client.get("/api/stats").json()["total"], 2)


class ExportTests(_Base):
    def setUp(self):
        super().setUp()
        with patch.object(unified, "_fetch_synthetic",
                          return_value=[_event("s1", "=HYPERLINK(\"x\")"), _event("s2")]), \
                patch.object(unified, "_read_real", return_value=([_event("r1", "ConsoleLogin")], [], [], False)), \
                patch.object(unified, "_analyze",
                             return_value=[_ok("review", "synthetic:INC-1", 70), _ok(), _ok()]):
            self.dataset = self.client.post("/api/ingest", json={"mode": "both", "count": 5}).json()["dataset_id"]

    def test_csv_export_has_header_rows_and_formula_protection(self):
        res = self.client.get("/api/export?format=csv")
        self.assertEqual(res.status_code, 200)
        self.assertIn("text/csv", res.headers["content-type"])
        self.assertIn("cloudloom-all-sources.csv", res.headers["content-disposition"])
        rows = list(csv.DictReader(io.StringIO(res.text)))
        self.assertEqual(len(rows), 3)
        by_id = {r["eventID"]: r for r in rows}
        self.assertEqual(by_id["s1"]["eventName"], "'=HYPERLINK(\"x\")")
        self.assertEqual(by_id["s1"]["status"], "review")
        self.assertEqual(by_id["s1"]["incident_id"], "synthetic:INC-1")
        self.assertEqual(by_id["r1"]["origin"], "real_aws")
        self.assertEqual(by_id["r1"]["synthetic"], "False")

    def test_json_and_jsonl_exports_with_origin_isolation(self):
        default = self.client.get("/api/export")
        self.assertIn("cloudloom-all-sources.jsonl", default.headers["content-disposition"])
        self.assertEqual(len(default.text.strip().splitlines()), 3)
        real = self.client.get("/api/export?format=json&origin=real_aws").json()
        self.assertEqual([e["eventID"] for e in real], ["r1"])
        synth = self.client.get("/api/export?format=jsonl&origin=synthetic")
        self.assertIn("cloudloom-synthetic.jsonl", synth.headers["content-disposition"])
        lines = [json.loads(x) for x in synth.text.splitlines()]
        self.assertTrue(all(x["metadata"]["origin"] == "synthetic" for x in lines))
        self.assertEqual(self.client.get("/api/export?origin=bogus").status_code, 400)
        self.assertEqual(self.client.get("/api/export?format=xml").status_code, 422)

    def test_dataset_downloads_in_all_formats(self):
        jsonl = self.client.get(f"/api/datasets/{self.dataset}/download")
        manifest = self.client.get(f"/api/datasets/{self.dataset}/manifest").json()
        import hashlib
        self.assertEqual(hashlib.sha256(jsonl.content).hexdigest(), manifest["sha256"])
        self.assertEqual(manifest["origins"], ["real_aws", "synthetic"])
        as_json = self.client.get(f"/api/datasets/{self.dataset}/download?format=json").json()
        self.assertEqual(len(as_json), 3)
        as_csv = self.client.get(f"/api/datasets/{self.dataset}/download?format=csv")
        self.assertIn(f"{self.dataset}.csv", as_csv.headers["content-disposition"])
        self.assertEqual(len(list(csv.DictReader(io.StringIO(as_csv.text)))), 3)
        self.assertEqual(self.client.get("/api/datasets/cl-missing/download?format=csv").status_code, 404)

    def test_clear_keeps_opensearch_and_reports_scope(self):
        body = self.client.delete("/api/events").json()
        self.assertEqual(body["opensearch"], "retained")
        self.assertEqual(self.client.get("/api/stats").json()["total"], 0)


class SchedulerTests(_Base):
    def tearDown(self):
        self.client.post("/api/ingestion/control", json={"action": "stop"})
        if unified.JOB_THREAD:
            unified.JOB_THREAD.join(timeout=5)
        super().tearDown()

    def test_invalid_scenario_and_interval_are_rejected(self):
        bad = self.client.post("/api/ingestion/control",
                               json={"action": "start", "mode": "synthetic", "scenario": "nope"})
        self.assertEqual(bad.status_code, 422)
        short = self.client.post("/api/ingestion/control",
                                 json={"action": "start", "mode": "synthetic", "interval_seconds": 10})
        self.assertEqual(short.status_code, 422)

    def test_start_pause_resume_stop_and_duplicate_start(self):
        calls = []

        def fake_ingest(request):
            calls.append(request)
            return {"count": 1, "dataset_id": "cl-1"}

        with patch.object(unified, "perform_ingest", side_effect=fake_ingest):
            start = self.client.post("/api/ingestion/control", json={
                "action": "start", "mode": "synthetic", "interval_seconds": 60, "scenario": "data_exposure"})
            self.assertEqual(start.status_code, 200)
            self.assertEqual(start.json()["interval_seconds"], 60)
            for _ in range(50):
                if self.client.get("/api/ingestion/status").json()["runs"] >= 1:
                    break
                time.sleep(0.05)
            status = self.client.get("/api/ingestion/status").json()
            self.assertEqual(status["runs"], 1)  # second run waits for the 60s interval
            self.assertIsNotNone(status["next_run"])
            self.assertEqual(calls[0].scenario, "data_exposure")
            again = self.client.post("/api/ingestion/control", json={"action": "start", "mode": "synthetic"})
            self.assertEqual(again.status_code, 409)
            self.assertEqual(self.client.post("/api/ingestion/control",
                                              json={"action": "pause"}).json()["state"], "paused")
            self.assertEqual(self.client.post("/api/ingestion/control",
                                              json={"action": "resume"}).json()["state"], "running")
            self.client.post("/api/ingestion/control", json={"action": "stop"})
            unified.JOB_THREAD.join(timeout=5)
            final = self.client.get("/api/ingestion/status").json()
            self.assertEqual(final["state"], "stopped")
            self.assertIsNone(final["next_run"])
            self.assertEqual(len(calls), 1)

    def test_scheduled_run_cannot_overlap_manual_ingestion(self):
        self.assertTrue(unified.INGEST_LOCK.acquire(blocking=False))
        try:
            with self.assertRaises(unified.HTTPException) as ctx:
                unified.perform_ingest(unified.IngestRequest(mode="synthetic"))
            self.assertEqual(ctx.exception.status_code, 409)
        finally:
            unified.INGEST_LOCK.release()


if __name__ == "__main__":
    unittest.main()

