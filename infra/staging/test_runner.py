"""No AWS or Neon access. Verify fail-closed and retry behavior."""

import datetime as dt
import json
import pathlib
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from run import REGION, Stage, schedule_end


class StagingSafety(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.stage = s = Stage.__new__(Stage)
        s.dir = pathlib.Path(work.name)
        s.account = "000000000000"
        s.args = SimpleNamespace(action="run", revision="a" * 40, mfa_file=None)
        s.file = s.dir / "run.json"
        s.data = {}
        s.name = "udbhavi-stg-aaaaaaa"
        s.aws = Mock()
        s.cf = Mock()
        s.s3 = Mock()
        s.record(
            stack=s.name,
            account=s.account,
            commit=s.args.revision,
            run="b" * 16,
            org="test",
        )

    def test_scheduler_requires_utc_milliseconds_even_on_whole_seconds(self):
        instant = dt.datetime.fromisoformat("2026-12-30T17:30:00+05:30")
        self.assertEqual(schedule_end(instant), "2026-12-30T12:00:00.000Z")
        self.assertEqual(
            schedule_end(instant.replace(microsecond=123456)),
            "2026-12-30T12:00:00.123Z",
        )

    @patch("run.boto3.Session")
    def test_unprotected_user_cannot_provision(self, session):
        session.return_value.get_credentials.return_value.token = None
        with self.assertRaisesRegex(RuntimeError, "MFA"):
            self.stage.preflight()
        self.stage.cf.create_change_set.assert_not_called()

    def test_foreign_account_is_never_cleaned(self):
        s = self.stage
        s.record(account="foreign")
        with self.assertRaisesRegex(RuntimeError, "identity mismatch"):
            s.clean()
        self.assertFalse(s.cf.mock_calls)
        self.assertFalse(s.s3.mock_calls)

    def test_mismatched_stack_tag_blocks_deletion(self):
        s = self.stage
        s.record(
            stack_id=f"arn:aws:cloudformation:{REGION}:{s.account}:stack/{s.name}/example"
        )
        s.cf.describe_stacks.return_value = {
            "Stacks": [{"StackStatus": "CREATE_COMPLETE", "Tags": []}]
        }
        with self.assertRaisesRegex(RuntimeError, "tag mismatch"):
            s.clean_stack()
        s.cf.delete_stack.assert_not_called()

    @patch("run.neon")
    def test_recreated_neon_project_is_not_the_original(self, neon):
        s = self.stage
        s.org = "test"
        s.record(project="old")
        neon.return_value = [
            {"name": s.name, "id": "new", "region_id": "aws-" + REGION}
        ]
        with self.assertRaisesRegex(RuntimeError, "Wrong project"):
            s.clean_project()
        neon.assert_called_once_with("projects", "list", "--org-id", "test")

    def test_one_failed_service_does_not_skip_other_cleanup(self):
        s = self.stage
        s.clean_stack = Mock(side_effect=TimeoutError)
        s.clean_secret = Mock()
        s.clean_code = Mock()
        s.clean_project = Mock()
        with self.assertRaisesRegex(RuntimeError, "Incomplete"):
            s.clean()
        for handler in [s.clean_secret, s.clean_code, s.clean_project]:
            handler.assert_called_once()
        self.assertEqual(json.loads(s.file.read_text())["cleanup_failures"], ["stack"])


if __name__ == "__main__":
    unittest.main()
