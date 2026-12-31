"""One-time, commit-bound CloudFormation update before normal alias promotion."""

import base64
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from release import aws, require


def validate(changes):
    fields = {"Gate": {"FunctionCode", "FunctionConfig"}}
    for entry in changes:
        change = entry["ResourceChange"]
        key = change["LogicalResourceId"]
        require(change["Action"] == "Modify" and change["Replacement"] == "False",
                "Unexpected resource lifecycle change")
        details = change["Details"]
        if key == "Edge":
            require(len(details) == 1 and details[0].get("Evaluation") == "Dynamic"
                    and details[0].get("ChangeSource") == "ResourceAttribute"
                    and details[0].get("CausingEntity") == "Gate.FunctionARN"
                    and details[0]["Target"]["Name"] == "DistributionConfig"
                    and details[0]["Target"]["RequiresRecreation"] == "Never",
                    "Unexpected distribution change")
        else:
            require(key in fields and {d["Target"]["Name"] for d in details} == fields.pop(key),
                    "Unexpected resource or property")
    require(not fields, "Incomplete change set")


def render(env, phase):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "template.json"
        subprocess.run(["node", "infra/delivery/domain.mjs", env, phase, str(path)],
                       env={"PATH": os.environ["PATH"]}, check=True)
        return json.loads(path.read_text())


def stage_api(name, template, version, values):
    api = template["Resources"]["Api"]["Properties"]
    fn = name + "-api"

    def read():
        return aws("lambda", "get-function-configuration", "--function-name", fn)

    original = read()
    current = original["Environment"]["Variables"]
    expected = api["Environment"]["Variables"]
    require(original["LastUpdateStatus"] == "Successful" and original["Version"] == "$LATEST"
            and all(current.get(k) == v for k, v in expected.items() if isinstance(v, str))
            and "STUDIO_OTP_RECIPIENT" not in current, "Unexpected API configuration")
    clients = {key: values[key] for provider in ("GOOGLE", "GITHUB", "LINKEDIN")
               for key in (provider + "_CLIENT_ID", provider + "_CLIENT_SECRET")}
    variables = {**current, **clients}
    description = api["Description"] + " social " + version
    if original["Description"] == description and current == variables:
        return
    require(original["Description"] == api["Description"] and not clients.keys() & current.keys(),
            "Unexpected existing social configuration")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "environment.json"
        path.write_text(json.dumps({"Variables": variables}))
        aws("lambda", "update-function-configuration", "--function-name", fn,
            "--revision-id", original["RevisionId"], "--environment", "file://" + str(path),
            "--description", description)
    for _ in range(30):
        updated = read()
        if updated["LastUpdateStatus"] != "InProgress":
            break
        time.sleep(2)
    require(updated["LastUpdateStatus"] == "Successful"
            and updated["Environment"]["Variables"] == variables
            and updated["Description"] == description
            and updated["Role"] == original["Role"]
            and updated["CodeSha256"] == original["CodeSha256"], "API configuration mismatch")


def configure(bundle):
    env = os.environ["TARGET"]
    require(env in ("staging", "production") and bundle["target"] == env
            and bundle["sha"] == os.environ["GITHUB_SHA"]
            and os.environ["GITHUB_REF"] == "refs/heads/main", "Wrong migration target or commit")
    name = "udbhavi-" + env
    before, after = render(env, "open"), render(env, "social")
    for field in ("ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "SESSION_TOKEN"):
        os.environ["AWS_" + field] = bundle[field]
    caller = aws("sts", "get-caller-identity")
    require(caller["Account"] == os.environ["ACCOUNT"]
            and caller["Arn"].endswith(":federated-user/" + name + "-social"), "Wrong migration identity")

    def cf(operation, *args):
        return aws("cloudformation", operation, "--stack-name", name, *args)

    def template():
        return cf("get-template", "--template-stage", "Original")["TemplateBody"]

    stack = cf("describe-stacks")["Stacks"][0]
    require(stack["StackStatus"] in ("UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE") and not stack.get("RoleARN"),
            "Unexpected stack status or service role")
    current = template()
    require(current in (before, after), "Unexpected deployed template")
    secret = name + "/social"
    version = bundle["version"]
    if env == "production" and not bundle["exists"]:
        # Keep values out of argv. Reuse the same request token for CLI retries.
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "clients.json"
            path.write_text(json.dumps(bundle["clients"], sort_keys=True))
            aws("secretsmanager", "create-secret", "--name", secret,
                "--client-request-token", version, "--secret-string", "file://" + str(path),
                "--tags", "Key=Project,Value=UdbhaviStudio")
    result = aws("secretsmanager", "get-secret-value", "--secret-id", secret,
                 "--version-id", version)
    values = json.loads(result["SecretString"])
    require("AWSCURRENT" in result["VersionStages"] and all(
        values.get(provider + "_CLIENT_" + field)
        for provider in ("GOOGLE", "GITHUB", "LINKEDIN") for field in ("ID", "SECRET")
    ), "Incomplete social credentials")
    if env == "production":
        require(values == bundle["clients"], "Unexpected production credentials")
    if current == after:
        require(any(p["ParameterKey"] == "SocialVersion" and p["ParameterValue"] == version
                    for p in stack["Parameters"]), "Unexpected existing version")
        return stage_api(name, after, version, values)
    params = [{"ParameterKey": key, "UsePreviousValue": True} for key in before["Parameters"]]
    params.append({"ParameterKey": "SocialVersion", "ParameterValue": version})
    change = cf("create-change-set", "--change-set-name",
                "social-" + os.environ["GITHUB_RUN_ID"] + "-" + os.environ["GITHUB_RUN_ATTEMPT"],
                "--change-set-type", "UPDATE", "--parameters", json.dumps(params),
                "--capabilities", "CAPABILITY_IAM", "--template-body", json.dumps(after))["Id"]
    for _ in range(60):
        plan = cf("describe-change-set", "--change-set-name", change)
        if plan["Status"] not in ("CREATE_PENDING", "CREATE_IN_PROGRESS"):
            break
        time.sleep(3)
    require(plan["Status"] == "CREATE_COMPLETE" and not plan.get("NextToken"), "Review change set")
    validate(plan["Changes"])
    require(template() == before, "Concurrent stack change")
    print("Verified CloudFront gate changes", flush=True)
    cf("execute-change-set", "--change-set-name", change)
    for _ in range(90):
        status = cf("describe-stacks")["Stacks"][0]["StackStatus"]
        if status != "UPDATE_IN_PROGRESS" and status != "UPDATE_COMPLETE_CLEANUP_IN_PROGRESS":
            break
        time.sleep(6)
    require(status == "UPDATE_COMPLETE" and template() == after, "Review stack update")
    stage_api(name, after, version, values)
    print("Social configuration ready for normal release promotion")


if __name__ == "__main__":
    raw = os.environ.pop("SOCIAL_MIGRATION", "")
    if not raw:
        sys.exit("Missing social migration input for this environment")
    try:
        configure(json.loads(base64.b64decode(raw, validate=True)))
        with open(os.environ["GITHUB_ENV"], "a") as env_file:
            print("CHECK_SOCIAL=true", file=env_file)
    except Exception as exc:
        # Do not print raw CLI errors, credentials or CloudFormation responses.
        sys.exit(str(exc) if type(exc) is RuntimeError else type(exc).__name__)
