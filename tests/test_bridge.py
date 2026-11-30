"""Bridge tests with CloudGuardian modules stubbed (no OpenSearch required)."""
import importlib
import os
import sys
import types
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

TOKEN = "t" * 40


def _load_bridge(source="synthetic"):
    search = MagicMock()
    search.ping.return_value = True
    stored = {}

    def index_event(doc):
        stored[doc["event_id"]] = doc
        return doc

    incident_store = {}
    search.exists.side_effect = lambda index, id: id in (stored if index == "events" else incident_store)
    pipeline = MagicMock()
    events = MagicMock()
    events.save_event.side_effect = index_event
    incidents = MagicMock()
    incidents.store = incident_store
    modules = {
        "app": types.ModuleType("app"),
        "app.pipeline": types.ModuleType("app.pipeline"),
        "app.pipeline.incident_pipeline": types.SimpleNamespace(incident_pipeline=pipeline),
        "app.storage": types.ModuleType("app.storage"),
        "app.storage.event_repository": types.SimpleNamespace(event_repository=events),
        "app.storage.incident_repository": types.SimpleNamespace(incident_repository=incidents),
        "app.storage.opensearch_client": types.SimpleNamespace(client=search),
        "app.utils": types.ModuleType("app.utils"),
        "app.utils.redaction": types.SimpleNamespace(redact_sensitive_data=lambda log: dict(log)),
    }
    with patch.dict(sys.modules, modules), \
            patch.dict(os.environ, {"BRIDGE_TOKEN": TOKEN, "GUARDIAN_SOURCE": source}):
        sys.modules.pop("bridge.guardian", None)
        module = importlib.import_module("bridge.guardian")
    sys.modules.pop("bridge.guardian", None)
    return module, pipeline, incidents, search, stored


def _raw(event_id, origin="synthetic"):
    return {"eventID": event_id, "eventTime": "2026-11-30T15:00:00Z",
            "metadata": {"origin": origin, "dataset_id": "cl-1"}}


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.bridge, self.pipeline, self.incidents, self.search, self.stored = _load_bridge()
        self.client = TestClient(self.bridge.app)
        self.headers = {"X-Bridge-Token": TOKEN}

    def test_incident_write_failure_reports_event_persisted(self):
        self.pipeline.process_event.return_value = {
            "event_id": "e1", "is_incident": True, "incident_id": "INC-1", "risk_score": 90,
            "timestamp": "2026-11-30 15:00:00+00:00"}
        self.incidents.save_incident.side_effect = RuntimeError("mapper_parsing_exception")
        res = self.client.post("/analyze", json={"events": [_raw("e1")]}, headers=self.headers)
        self.assertEqual(res.status_code, 200, res.text)
        result = res.json()["results"][0]
        self.assertFalse(result["ok"])
        self.assertTrue(result["event_persisted"])
        self.assertEqual(result["verdict_status"], "review")
        self.assertEqual(result["incident_id"], "synthetic:INC-1")
        self.assertIn("synthetic:e1", self.stored)
        self.assertEqual(self.stored["synthetic:e1"]["timestamp"], "2026-11-30T15:00:00+00:00")

    def test_mapping_conflict_falls_back_to_raw_log_json_for_events_and_incidents(self):
        raw = _raw("e3")
        raw["requestParameters"] = {"bucketPolicy": {"Statement": [{"Principal": "*"}]}}
        self.pipeline.process_event.return_value = {
            "event_id": "e3", "is_incident": True, "incident_id": "INC-3", "risk_score": 70,
            "raw_log": raw, "alerts": [{"event": {"raw_log": raw}}]}

        def save_event(doc):
            if isinstance(doc["raw_log"].get("requestParameters"), dict):
                return doc  # OpenSearch rejected it; CloudGuardian swallows the error
            self.stored[doc["event_id"]] = doc
            return doc

        def save_incident(doc):
            if "raw_log_json" not in doc["alerts"][0]["event"]:
                raise RuntimeError("mapper_parsing_exception")
            self.incidents.store[doc["incident_id"]] = doc

        self.bridge.event_repository.save_event.side_effect = save_event
        self.incidents.save_incident.side_effect = save_incident
        self.search.indices.exists.return_value = True
        self.search.indices.get_mapping.return_value = {"events": {"mappings": {}}, "incidents": {"mappings": {}}}
        res = self.client.post("/analyze", json={"events": [raw]}, headers=self.headers).json()
        result = res["results"][0]
        self.assertTrue(result["ok"], result)
        self.assertTrue(result["raw_log_fallback"])
        stored = self.stored["synthetic:e3"]
        self.assertNotIn("requestParameters", stored["raw_log"])
        self.assertEqual(stored["raw_log"]["metadata"]["origin"], "synthetic")
        import json as _json
        self.assertEqual(_json.loads(stored["raw_log_json"])["requestParameters"],
                         raw["requestParameters"])
        self.assertIn("synthetic:INC-3", self.incidents.store)
        self.search.indices.put_mapping.assert_called()

    def test_existing_incident_is_not_overwritten(self):
        self.incidents.store["synthetic:INC-4"] = {"notes": ["analyst note"]}
        self.pipeline.process_event.return_value = {"event_id": "e4", "is_incident": True,
                                                    "incident_id": "INC-4", "risk_score": 50}
        res = self.client.post("/analyze", json={"events": [_raw("e4")]}, headers=self.headers).json()
        self.assertTrue(res["results"][0]["ok"])
        self.incidents.save_incident.assert_not_called()

    def test_pipeline_failure_before_persistence_returns_502(self):
        self.pipeline.process_event.side_effect = ValueError("bad event")
        res = self.client.post("/analyze", json={"events": [_raw("e2")]}, headers=self.headers)
        self.assertEqual(res.status_code, 502)
        self.assertEqual(res.json()["detail"]["stage"], "pipeline_processing")
        self.assertEqual(self.stored, {})

    def test_cross_source_and_auth_are_enforced(self):
        self.assertEqual(self.client.post("/analyze", json={"events": [_raw("x", "real_aws")]},
                                          headers=self.headers).status_code, 400)
        self.assertEqual(self.client.post("/analyze", json={"events": [_raw("x")]},
                                          headers={"X-Bridge-Token": "wrong"}).status_code, 401)
        self.assertEqual(self.client.get("/inventory").status_code, 401)
        self.assertEqual(self.client.post("/documents", json={"ids": ["real_aws:1"]},
                                          headers=self.headers).status_code, 400)

    def test_inventory_pages_with_search_after_scoped_to_source(self):
        self.search.indices.exists.return_value = True
        pages = [
            {"hits": {"hits": [{"_id": "synthetic:a", "sort": ["synthetic:a"]},
                               {"_id": "synthetic:b", "sort": ["synthetic:b"]}]}},
            {"hits": {"hits": []}},
        ]
        bodies = []

        def search(index, body):
            bodies.append(dict(body))
            return pages[len(bodies) - 1]

        self.search.search.side_effect = search
        res = self.client.get("/inventory", headers=self.headers).json()
        self.assertEqual(res, {"source": "synthetic", "count": 2, "ids": ["synthetic:a", "synthetic:b"]})
        self.assertEqual(bodies[0]["query"], {"prefix": {"event_id": "synthetic:"}})
        self.assertEqual(bodies[1]["search_after"], ["synthetic:b"])

    def test_documents_returns_found_sources_only(self):
        self.search.mget.return_value = {"docs": [
            {"_id": "synthetic:a", "found": True, "_source": {"event_id": "synthetic:a"}},
            {"_id": "synthetic:z", "found": False}]}
        res = self.client.post("/documents", json={"ids": ["synthetic:a", "synthetic:z"]},
                               headers=self.headers).json()
        self.assertEqual(res, {"documents": [{"event_id": "synthetic:a"}]})


if __name__ == "__main__":
    unittest.main()
