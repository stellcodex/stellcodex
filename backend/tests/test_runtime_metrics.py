import unittest
from unittest.mock import patch

from app.services import runtime_metrics as metrics


class RuntimeMetricsTest(unittest.TestCase):
    @patch.object(metrics.time, "sleep")
    @patch.object(metrics.Path, "read_text", side_effect=[
        "cpu 20 0 0 80 0 0 0 0", "cpu 45 0 0 155 0 0 0 0",
        "MemTotal: 1024 kB\nMemAvailable: 256 kB", "3700.25 0",
    ])
    def test_usage(self, read, sleep):
        sample = metrics.runtime_metrics()
        self.assertEqual(sample["cpu"], 25)
        self.assertEqual(sample["memory"], [768 * 1024, 1024 * 1024])
        self.assertEqual(sample["uptime"], 3700)

    @patch.object(metrics.Path, "read_text", side_effect=OSError)
    @patch.object(metrics.shutil, "disk_usage", side_effect=OSError)
    def test_unavailable(self, disk, read):
        sample = metrics.runtime_metrics()
        for field in ("cpu", "memory", "disk", "uptime"):
            self.assertIsNone(sample[field])
