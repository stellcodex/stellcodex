import unittest
from unittest.mock import Mock, patch
from redis.exceptions import ConnectionError
from app.cad_demand import wait_for_work


class TestDemand(unittest.TestCase):
    def check_delay(self, heads, delay):
        queue = Mock()
        queue.get_job_ids.side_effect = heads
        with patch("app.cad_demand.time") as clock:
            clock.monotonic.side_effect = lambda: clock.sleep.call_count * 2
            wait_for_work(queue, delay)
            self.assertEqual(queue.get_job_ids.call_count, len(heads))
            queue.get_job_ids.assert_called_with(length=1)
            queue.connection.set.assert_any_call("stell:cad:watcher", "1", ex=30)

    def test_secondary(self):
        self.check_delay([[], ["a"], [], ["b"], ["b"]], 2)

    def test_fallback(self):
        self.check_delay([["a"]] * 45 + [["b"]] * 46, 90)

    def test_outage(self):
        self.check_delay([["a"], ConnectionError(), ["a"], ["a"]], 2)
