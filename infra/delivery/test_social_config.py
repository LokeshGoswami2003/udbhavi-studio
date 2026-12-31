import os
import subprocess
import sys
from pathlib import Path
import unittest
from unittest.mock import patch

from social_config import configure, validate


def change(key, *fields):
    return {"ResourceChange": {
        "LogicalResourceId": key,
        "Replacement": "False",
        "Action": "Modify",
        "Details": [{"Target": {"Name": field}} for field in fields],
    }}


class Migration(unittest.TestCase):
    def test_requested_migration_requires_input(self):
        result = subprocess.run(
            [sys.executable, "-I", str(Path(__file__).with_name("social_config.py"))],
            env={**os.environ, "SOCIAL_MIGRATION": ""},
            capture_output=True,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"Missing social migration input", result.stderr)

    def test_change_set(self):
        api = change("Api", "Environment", "Description")
        gate = change("Gate", "FunctionConfig", "FunctionCode")
        validate([api, gate])
        edge = change("Edge", "DistributionConfig")
        with self.assertRaises(RuntimeError):
            validate([api, gate, edge])
        detail = edge["ResourceChange"]["Details"][0]
        detail.update(Evaluation="Dynamic", ChangeSource="ResourceAttribute",
                      CausingEntity="Gate.FunctionARN")
        detail["Target"]["RequiresRecreation"] = "Never"
        validate([api, gate, edge])
        for plan in ([api], [api, gate, change("ApiRole", "Policies")],
                     [gate, change("Api", "Environment", "Description", "Code")]):
            with self.assertRaises(RuntimeError):
                validate(plan)
        api["ResourceChange"]["Replacement"] = "Conditional"
        with self.assertRaises(RuntimeError):
            validate([api, gate])

    @patch.dict(os.environ, TARGET="staging", GITHUB_SHA="abc", GITHUB_REF="refs/heads/main")
    def test_wrong_target_or_commit(self):
        for bundle in ({"target": "production", "sha": "abc"},
                       {"target": "staging", "sha": "old"}):
            with self.assertRaisesRegex(RuntimeError, "Wrong migration target"):
                configure(bundle)
