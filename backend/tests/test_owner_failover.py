"""Isolated continuity drill. No outbound calls and no production user data."""
import os
import unittest
from unittest.mock import patch
from app.services import owner_continuity as continuity
from app.services import owner_chat_gateway as gateway


@patch.dict(os.environ, {"STELLCODEX_OWNER_CHAT_URL": "https://example.invalid/stell-owner/chat"})
class Drill(unittest.TestCase):
    def test_failover_resume(self):
        owner = ("probe", "test")
        with patch.object(continuity, "_ask", return_value="1 inç = 25,4 mm") as worker, \
                patch.object(gateway, "build_opener") as opener:
            opener.return_value.open.return_value.__enter__.return_value.read.return_value = b'{"reply":"96"}'
            self.assertIn("AWS 96", continuity.failover_drill(owner, "synthetic"))
            worker.assert_called_once_with(["1 inç kaç mm?"])
            opener.assert_called_once()
            self.assertFalse(any(k[0] == owner for k in continuity._history))

    def test_offline_worker_does_not_report_success(self):
        with patch.object(continuity, "_ask", return_value=""), patch.object(gateway, "build_opener") as opener:
            self.assertIn("kısmi", continuity.failover_drill(("probe","test"), "synthetic"))
            opener.assert_not_called()
