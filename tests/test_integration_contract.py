import unittest
from integration.schema import adapt

class ContractTests(unittest.TestCase):
    def test_cloudguardian_aws_fields_preserved(self):
        source = {"id": "log-1", "eventTime": "2026-11-26T09:00:00Z",
                  "eventSource": "iam.amazonaws.com", "eventName": "GetUser",
                  "awsRegion": "ap-south-1", "sourceIPAddress": "192.0.2.10",
                  "userIdentity": {"type": "IAMUser", "userName": "demo"}}
        result = adapt(source, "dataset-123")
        self.assertEqual(result["eventName"], "GetUser")
        self.assertEqual(result["eventSource"], "iam.amazonaws.com")
        self.assertEqual(result["userIdentity"], source["userIdentity"])
        self.assertEqual(result["metadata"]["origin"], "synthosec")
        self.assertEqual(result["metadata"]["dataset_id"], "dataset-123")
        self.assertTrue(result["metadata"]["synthetic"])

if __name__ == "__main__":
    unittest.main()
