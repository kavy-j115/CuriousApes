import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from src.scheduler import sync_new_clients as mod


class DueTests(unittest.TestCase):
    def _run(self, ids, attempts, now):
        with tempfile.TemporaryDirectory() as d:
            state = Path(d) / "state.json"
            state.write_text(json.dumps(attempts))
            calls = []
            with patch.object(mod, "STATE_FILE", state), \
                 patch.object(mod, "pending_clients", return_value=ids), \
                 patch.object(mod.psycopg2, "connect"), \
                 patch.object(mod.os.environ, "get", return_value="x"), \
                 patch.object(mod, "load_dotenv"), \
                 patch.object(mod.time, "time", return_value=now), \
                 patch.object(mod.subprocess, "call", side_effect=lambda a: calls.append(a) or 0):
                mod.main()
            return calls

    def test_recent_failure_waits(self):
        self.assertEqual(self._run({"a": 1000.0}, {"a": 5000.0}, 5100.0), [])

    def test_hour_later_retries(self):
        self.assertEqual(len(self._run({"a": 1000.0}, {"a": 5000.0}, 9000.0)), 1)

    def test_reinstall_after_last_attempt_retries_at_once(self):
        self.assertEqual(len(self._run({"a": 5050.0}, {"a": 5000.0}, 5100.0)), 1)


if __name__ == "__main__":
    unittest.main()
