import unittest
from unittest.mock import patch
from app.services import preview_pool as pool


class PreviewHealth(unittest.TestCase):
    def test_capacity_is_independent_of_liveness(self):
        with patch.object(pool.time, "monotonic", return_value=100), \
             patch.dict(pool.workers, {"a": 71}, clear=True), \
             patch.dict(pool.waiting, dict.fromkeys(range(4))):
            self.assertTrue(pool.connected())
            self.assertFalse(pool.available())
            pool.workers["a"] = 70
            self.assertFalse(pool.connected())
