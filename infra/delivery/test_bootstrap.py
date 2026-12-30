"""Exercise trust setup against fixtures only."""

import contextlib
import io
import os
import unittest
from unittest.mock import patch

import bootstrap as b


class Trust(unittest.TestCase):
    def setUp(self):
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        self.calls = []
        self.repo = "owner/studio"
        self.subject = "repo:owner@42/studio@18"
        self.account = "0" * 12

    def gh(self, path, method="GET", data=None):
        self.calls.append((path, method, data))
        if method != "GET":
            return {}
        if path.endswith("/owner/studio"):
            return {
                "owner": {"login": "owner", "type": "User", "id": 42},
                "full_name": self.repo,
                "name": "studio",
                "id": 18,
                "default_branch": "main",
                "permissions": {"admin": True},
            }
        if path.endswith("/rules/branches/main"):
            return [{"type": "pull_request"}, {"type": "required_status_checks"}]
        if path.endswith("/sub"):
            return {"use_immutable_subject": True, "sub_claim_prefix": self.subject}
        if path.endswith("/environments?per_page=100"):
            return {"total_count": 0, "environments": []}
        if path.endswith("/deployment-branch-policies"):
            return {
                "total_count": 1,
                "branch_policies": [{"name": "main", "type": "branch"}],
            }
        if path.endswith("/variables?per_page=100"):
            return {"total_count": 0, "variables": []}
        if path.endswith("/variables/AWS_ACCOUNT_ID"):
            return {"value": self.account}
        return {
            "deployment_branch_policy": {"custom_branch_policies": True},
            "protection_rules": [
                {
                    "type": "required_reviewers",
                    "reviewers": [{"type": "User", "reviewer": {"id": 42}}],
                }
            ],
        }

    def service(self, service, operation, *args):
        self.calls.append((service, operation, args))
        if service == "sts":
            return {"Account": self.account}
        if service == "iam":
            return {"OpenIDConnectProviderList": []}
        self.assertEqual(service, "cloudformation")
        return {}

    def invoke(self, account):
        with (
            patch("bootstrap.github", self.gh),
            patch("bootstrap.aws", self.service),
            patch.dict(os.environ, AWS_SESSION_TOKEN="fake"),
        ):
            b.main(self.repo, account)

    def test_plan_is_read_only(self):
        self.invoke(None)
        self.assertTrue(
            all(
                op in {"GET", "list-open-id-connect-providers", "get-caller-identity"}
                for _, op, _ in self.calls
            )
        )

    def test_mutable_subject_rejected(self):
        self.subject = "repo:owner/studio"
        with self.assertRaisesRegex(RuntimeError, "OIDC subject"):
            self.invoke(self.account)

    def test_wrong_account_cannot_change_github(self):
        with self.assertRaisesRegex(RuntimeError, "matching account"):
            self.invoke("1" * 12)
        self.assertFalse(any(op == "PUT" for _, op, _ in self.calls))

    def test_apply_sets_reviewer_and_only_creates_trust(self):
        self.invoke(self.account)
        settings = {
            path.split("/")[-1]: data for path, op, data in self.calls if op == "PUT"
        }
        self.assertEqual(
            settings["production"]["reviewers"], [{"type": "User", "id": 42}]
        )
        self.assertEqual(settings["staging"]["reviewers"], [])
        self.assertEqual(
            [op for service, op, _ in self.calls if service == "cloudformation"],
            ["create-stack", "wait"],
        )
        self.assertEqual(
            [
                data
                for path, op, data in self.calls
                if op == "POST" and path.endswith("policies")
            ],
            [{"name": "main", "type": "branch"}] * 2,
        )
