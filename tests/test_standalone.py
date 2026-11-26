import unittest
from standalone.core import generate, classify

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
