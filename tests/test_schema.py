import unittest
from integration.schema import adapt

class SchemaTests(unittest.TestCase):
    def test_provenance(self):
        event = {"eventTime": "2026-01-01T00:00:00Z", "eventSource": "iam.amazonaws.com", "eventName": "GetUser"}
        a = adapt(event, "demo")
        self.assertTrue(a["metadata"]["synthetic"])
        self.assertEqual(a["eventID"], adapt(event, "demo")["eventID"])
        self.assertNotIn("metadata", event)

    def test_invalid(self):
        with self.assertRaises(ValueError):
            adapt({}, "demo")

if __name__ == "__main__":
    unittest.main()
