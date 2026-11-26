import unittest
from fastapi.testclient import TestClient
from standalone.core import generate, classify
from standalone.server import app

class StandaloneTests(unittest.TestCase):
    def test_generation(self):
        events = generate(3, "routine")
        self.assertEqual(len(events), 3)
        self.assertEqual(len({e["eventID"] for e in events}), 3)
        self.assertTrue(all(e["metadata"]["synthetic"] for e in events))
        self.assertEqual(classify(events[0])[0], "informational")
    def test_review(self):
        self.assertEqual(classify(generate(1, "denied")[0])[0], "review")
    def test_bounds(self):
        with self.assertRaises(ValueError):
            generate(1001, "routine")

    def test_server_routes(self):
        client = TestClient(app)
        # Clear existing
        del_resp = client.delete("/api/events")
        self.assertEqual(del_resp.status_code, 200)

        # Home index
        home_resp = client.get("/")
        self.assertEqual(home_resp.status_code, 200)
        self.assertIn("CloudLoom", home_resp.text)

        # Health
        health_resp = client.get("/health")
        self.assertEqual(health_resp.status_code, 200)
        self.assertEqual(health_resp.json(), {"status": "ok"})

        # Generate routine
        gen_resp = client.post("/api/generate", json={"count": 5, "scenario": "routine"})
        self.assertEqual(gen_resp.status_code, 200)
        self.assertEqual(gen_resp.json()["count"], 5)

        # Stats
        stats_resp = client.get("/api/stats")
        self.assertEqual(stats_resp.status_code, 200)
        stats = stats_resp.json()
        self.assertEqual(stats["total"], 5)
        self.assertEqual(stats["informational"], 5)
        self.assertEqual(stats["review"], 0)

        # Events list
        events_resp = client.get("/api/events")
        self.assertEqual(events_resp.status_code, 200)
        self.assertEqual(len(events_resp.json()), 5)

        # Clear again
        clear_resp = client.delete("/api/events")
        self.assertEqual(clear_resp.status_code, 200)
        stats_after = client.get("/api/stats").json()
        self.assertEqual(stats_after["total"], 0)

