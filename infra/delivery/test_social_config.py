import os
import subprocess
import sys
from pathlib import Path
import unittest
from unittest.mock import patch

from social_config import configure, stage_api, validate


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
        validate([gate])
        edge = change("Edge", "DistributionConfig")
        with self.assertRaises(RuntimeError):
            validate([gate, edge])
        detail = edge["ResourceChange"]["Details"][0]
        detail.update(Evaluation="Dynamic", ChangeSource="ResourceAttribute",
                      CausingEntity="Gate.FunctionARN")
        detail["Target"]["RequiresRecreation"] = "Never"
        validate([gate, edge])
        for plan in ([api], [api, gate], [gate, change("ApiRole", "Policies")],
                     [gate, change("Api", "Environment", "Description", "Code")]):
            with self.assertRaises(RuntimeError):
                validate(plan)
        gate["ResourceChange"]["Replacement"] = "Conditional"
        with self.assertRaises(RuntimeError):
            validate([gate])

    @patch("social_config.aws")
    def test_stage_only_clients_on_unpublished_api(self, aws):
        variables = {"PUBLIC_ORIGIN": "https://stage.udbhavi.in", "SES_FROM": "stage@example.org"}
        api = {"Description": "base", "Environment": {"Variables": variables}}
        template = {"Resources": {"Api": {"Properties": api}}}
        config = dict(api, LastUpdateStatus="Successful", Version="$LATEST",
                      Role="existing", CodeSha256="digest", RevisionId="revision")
        clients = {p + "_CLIENT_" + k: "fixture" for p in ("GOOGLE", "GITHUB", "LINKEDIN")
                   for k in ("ID", "SECRET")}

        def request(service, operation, *args):
            self.assertEqual(service, "lambda")
            if operation == "get-function-configuration":
                return dict(config)
            self.assertEqual(operation, "update-function-configuration")
            self.assertEqual(args[args.index("--revision-id") + 1], "revision")
            self.assertNotIn("fixture", str(args))
            path = args[args.index("--environment") + 1].removeprefix("file://")
            import json
            config["Environment"] = json.loads(Path(path).read_text())
            config["Description"] = args[args.index("--description") + 1]

        aws.side_effect = request
        for _ in range(2):
            stage_api("udbhavi-staging", template, "version", dict(clients, SES_FROM="private"))
        self.assertEqual(config["Environment"]["Variables"], {**variables, **clients})
        self.assertEqual(aws.call_count, 4)

    @patch.dict(os.environ, TARGET="staging", GITHUB_SHA="abc", GITHUB_REF="refs/heads/main")
    def test_wrong_target_or_commit(self):
        for bundle in ({"target": "production", "sha": "abc"},
                       {"target": "staging", "sha": "old"}):
            with self.assertRaisesRegex(RuntimeError, "Wrong migration target"):
                configure(bundle)
