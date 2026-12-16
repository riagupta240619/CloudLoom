import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from integration.wazuh_pull import sync, validate_dataset, loopback_url, publish_once


class WazuhPullTests(unittest.TestCase):
    def setUp(self):
        self.ident = "cl-test"
        self.raw = b"".join((json.dumps({"eventID": str(i), "metadata": {
            "origin": origin, "synthetic": origin == "synthetic"
        }}) + "\n").encode() for i, origin in enumerate(["real_aws", "synthetic"]))
        self.manifest = {"dataset_id": self.ident, "sha256": hashlib.sha256(self.raw).hexdigest(),
                         "event_count": 2}

    def getter(self, base, path):
        if path.endswith("/manifest"):
            return json.dumps(self.manifest).encode()
        if path.endswith("/download?format=jsonl"):
            return self.raw
        return json.dumps([{"dataset_id": self.ident}]).encode()

    def test_real_only_and_repeat(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            first = sync("http://127.0.0.1:8080", p, {"real_aws"}, getter=self.getter)
            second = sync("http://127.0.0.1:8080", p, {"real_aws"}, getter=self.getter)
            self.assertEqual(first["published_files"], 1)
            self.assertEqual(second["existing_files"], 1)
            self.assertFalse((p / "synthetic").exists())
            self.assertEqual(len((p / "real_aws/cl-test.jsonl").read_text().splitlines()), 1)

    def test_both_are_separate(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            sync("http://localhost:8080", p, {"synthetic", "real_aws"}, getter=self.getter)
            for origin in ("synthetic", "real_aws"):
                event = json.loads((p / origin / "cl-test.jsonl").read_text())
                self.assertEqual(event["metadata"]["origin"], origin)

    def test_bad_checksum_rejected(self):
        with self.assertRaises(ValueError):
            validate_dataset(self.ident, self.manifest, self.raw + b" ")

    def test_bad_provenance_rejected(self):
        raw = self.raw.replace(b'"synthetic": false', b'"synthetic": true')
        manifest = dict(self.manifest, sha256=hashlib.sha256(raw).hexdigest())
        with self.assertRaises(ValueError):
            validate_dataset(self.ident, manifest, raw)

    def test_nonlocal_or_credential_url_rejected(self):
        for url in ("http://example.org", "http://user:pass@localhost", "file:///tmp/x"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                loopback_url(url)

    def test_changed_published_file_not_replaced(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            publish_once(p, self.ident, b"first\n")
            with self.assertRaises(ValueError):
                publish_once(p, self.ident, b"second\n")
            self.assertEqual((p / "cl-test.jsonl").read_bytes(), b"first\n")


if __name__ == "__main__":
    unittest.main()
