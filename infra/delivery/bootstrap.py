"""Plan trust using GitHub/CLI metadata. Apply only with an MFA-backed session."""

import argparse
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from release import aws, require


def github(path, method="GET", data=None):
    args = ["gh", "api", path, "--method", method]
    if data is not None:
        args.extend(["--input", "-"])
    result = subprocess.run(
        args,
        input=json.dumps(data).encode() if data is not None else None,
        check=False,
        capture_output=True,
        timeout=45,
    )
    require(result.returncode == 0, f"GitHub {method} failed for {path}")
    return json.loads(result.stdout or b"{}")


def protect(path, env, reviewer, account, exists, apply):
    base = path + "/environments/" + env
    if not exists:
        if not apply:
            print("Would create main-only GitHub environment:", env)
            return
        settings = {
            "deployment_branch_policy": {
                "protected_branches": False,
                "custom_branch_policies": True,
            },
            "reviewers": [{"type": "User", "id": reviewer}]
            if env == "production"
            else [],
            "prevent_self_review": False,
        }
        github(base, "PUT", settings)
        github(
            base + "/deployment-branch-policies",
            "POST",
            {"name": "main", "type": "branch"},
        )
    config = github(base)
    require(
        (config.get("deployment_branch_policy") or {}).get("custom_branch_policies"),
        "Review existing deployment restrictions",
    )
    policies = github(base + "/deployment-branch-policies")
    require(
        policies["total_count"] == 1
        and [(item["name"], item["type"]) for item in policies["branch_policies"]]
        == [("main", "branch")],
        "Only main may deploy",
    )
    if env == "production":
        require(
            any(
                rule["type"] == "required_reviewers"
                and any(
                    item["type"] == "User" and item["reviewer"]["id"] == reviewer
                    for item in rule["reviewers"]
                )
                for rule in config["protection_rules"]
            ),
            "Production owner approval required",
        )
    variables = github(base + "/variables?per_page=100")
    require(variables["total_count"] <= 100, "Check environment variables manually")
    current = {v["name"]: v["value"] for v in variables["variables"]}
    if "AWS_ACCOUNT_ID" not in current:
        if apply:
            github(
                base + "/variables",
                "POST",
                {"name": "AWS_ACCOUNT_ID", "value": account},
            )
            current["AWS_ACCOUNT_ID"] = github(base + "/variables/AWS_ACCOUNT_ID")[
                "value"
            ]
        else:
            print("Would configure AWS_ACCOUNT_ID for", env)
            return
    require(current["AWS_ACCOUNT_ID"] == account, "Wrong environment account")
    print("Verified GitHub protection for", env)


def main(repo, apply):
    require(re.fullmatch(r"[\w-]+/[\w.-]+", repo), "Use owner/repository")
    path = "repos/" + repo
    meta = github(path)
    owner = meta["owner"]
    require(
        meta["full_name"] == repo
        and meta["default_branch"] == "main"
        and owner["type"] == "User"
        and meta["permissions"]["admin"],
        "Check owner, branch or permissions",
    )
    require(
        {"pull_request", "required_status_checks"}
        <= {rule["type"] for rule in github(path + "/rules/branches/main")},
        "Protect main first",
    )
    oidc = github(path + "/actions/oidc/customization/sub")
    expected = f"repo:{owner['login']}@{owner['id']}/{meta['name']}@{meta['id']}"
    require(
        oidc.get("use_immutable_subject") and oidc.get("sub_claim_prefix") == expected,
        "Unexpected repository OIDC subject",
    )
    account = aws("sts", "get-caller-identity")["Account"]
    if apply:
        require(
            os.environ.get("AWS_SESSION_TOKEN") and account == apply,
            "An explicitly selected temporary session and matching account are required",
        )
    providers = aws("iam", "list-open-id-connect-providers")[
        "OpenIDConnectProviderList"
    ]
    existing = next(
        (
            p["Arn"]
            for p in providers
            if p["Arn"].endswith("/token.actions.githubusercontent.com")
        ),
        None,
    )
    if existing:
        provider = aws(
            "iam",
            "get-open-id-connect-provider",
            "--open-id-connect-provider-arn",
            existing,
        )
        require(
            "sts.amazonaws.com" in provider["ClientIDList"], "Review existing audience"
        )
    environments = github(path + "/environments?per_page=100")
    require(environments["total_count"] <= 100, "Review environment inventory")
    names = {e["name"] for e in environments["environments"]}
    for env in ("staging", "production"):
        protect(path, env, owner["id"], account, env in names, apply)
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "oidc.json"
        subprocess.run(
            ["node", str(Path(__file__).with_name("oidc.mjs")), str(file)], check=True
        )
        params = {
            "Owner": owner["login"],
            "OwnerId": owner["id"],
            "Repository": meta["name"],
            "RepositoryId": meta["id"],
            "ExistingProvider": "yes" if existing else "no",
        }
        print("OIDC provider:", "reuse" if existing else "create")
        print(
            "Repository identity verified. Two environment roles. No application release."
        )
        if not apply:
            return
        # Create only. Never automatically replace a provider or update existing roles.
        stack = "udbhavi-github-oidc"
        aws(
            "cloudformation",
            "create-stack",
            "--stack-name",
            stack,
            "--template-body",
            "file://" + str(file),
            "--capabilities",
            "CAPABILITY_NAMED_IAM",
            "--parameters",
            *[
                f"ParameterKey={key},ParameterValue={val}"
                for key, val in params.items()
            ],
        )
        aws("cloudformation", "wait", "stack-create-complete", "--stack-name", stack)
        print(
            "Created the trust stack. Run the two identity-only checks from protected main."
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("repo")
    parser.add_argument(
        "--apply-account", help="Create trust in this AWS account using an MFA session"
    )
    args = parser.parse_args()
    main(args.repo, args.apply_account)
