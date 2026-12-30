"""One synthetic run. Execute from the Studio root. Never load real app secrets."""

import argparse
import datetime as dt
import hashlib
import json
import mimetypes
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import tarfile
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

REGION = "ap-southeast-1"
ROOT = pathlib.Path(__file__).resolve().parents[2]
TOOLS = pathlib.Path(__file__).parent.resolve()
UTC = dt.UTC


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def child(cmd, payload=None, timeout=90):
    # Suppress provider error bodies, which can include connection strings.
    keep = (
        "PATH",
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "SYSTEMROOT",
        "TEMP",
        "TMP",
        "TMPDIR",
        "HOMEDRIVE",
        "HOMEPATH",
    )
    env = {k: os.environ[k] for k in keep if k in os.environ}
    p = subprocess.run(
        cmd,
        check=False,
        cwd=ROOT,
        env={**env, "CI": "true", "AWS_EC2_METADATA_DISABLED": "true"},
        input=json.dumps(payload),
        capture_output=True,
        encoding="utf8",
        timeout=timeout,
    )
    if p.returncode:
        code = re.search(r"Fixture failed [A-Za-z]+ [A-Z_0-9]+ [0-9]+", p.stderr)
        raise RuntimeError(
            "Subprocess failed: "
            + str(cmd[1]).split(os.sep)[-1]
            + " "
            + str(cmd[2])
            + (" " + code.group() if code else "")
        )
    return p.stdout.strip()


def neon(*args, raw=False):
    cli = shutil.which("neon.cmd" if os.name == "nt" else "neon")
    require(cli, "Neon CLI required")
    cmd = (
        ["node", str(pathlib.Path(cli).parent / "node_modules/neon/dist/cli.js")]
        if os.name == "nt"
        else [cli]
    )
    text = child(cmd + list(args) + ([] if raw else ["--output", "json"]))
    return text if raw else json.loads(text)


def fixture(action, **data):
    return json.loads(child(["node", str(TOOLS / "fixture.mjs"), action], data))


def session(mfa_file=None):
    sts = boto3.client("sts", region_name=REGION)
    who = sts.get_caller_identity()
    require(not who["Arn"].endswith(":root"), "Root is not a staging operator")
    if boto3.Session().get_credentials().token and not mfa_file:
        return boto3.Session(region_name=REGION)
    params = {}
    if mfa_file:
        devices = boto3.client("iam").list_mfa_devices()["MFADevices"]
        require(
            len(devices) == 1,
            "Select a temporary profile when multiple MFA devices are registered",
        )
        params = {
            "SerialNumber": devices[0]["SerialNumber"],
            "TokenCode": mfa_file.read_text().strip(),
        }
    c = sts.get_session_token(DurationSeconds=7200, **params)["Credentials"]
    return boto3.Session(
        region_name=REGION,
        aws_access_key_id=c["AccessKeyId"],
        aws_secret_access_key=c["SecretAccessKey"],
        aws_session_token=c["SessionToken"],
    )


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def schedule_end(expiry):
    # CloudFormation's Scheduler resource requires an explicit millisecond field.
    return (
        expiry.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    )


class Stage:
    def __init__(self, args):
        self.args = args
        self.name = "udbhavi-stg-" + args.revision[:7]
        self.dir = args.directory.resolve()
        require(
            self.dir.is_dir() and not self.dir.is_relative_to(ROOT),
            "Use private operations storage outside the repository",
        )
        self.file = self.dir / "run.json"
        self.data = {}
        self.aws = session(args.mfa_file)
        self.account = self.aws.client("sts").get_caller_identity()["Account"]
        self.cf = self.aws.client("cloudformation")
        self.sm = self.aws.client("secretsmanager")
        self.s3 = self.aws.client("s3", config=Config(max_pool_connections=12))
        self.template = self.dir / "stack.json"

    def record(self, **values):
        self.data.update(values)
        temp = self.file.with_suffix(".tmp")
        temp.write_text(json.dumps(self.data, indent=2))
        temp.replace(self.file)

    def preflight(self):
        if self.args.action == "run":
            # GetSessionToken without MFA cannot manage IAM resources.
            require(
                self.args.mfa_file or boto3.Session().get_credentials().token,
                "Use an MFA session or temporary deployment profile",
            )
            if ":user/" in self.aws.client("sts").get_caller_identity()["Arn"]:
                self.aws.client("iam").get_user()
        require(not self.file.exists(), "Use a fresh run directory")
        require(
            re.fullmatch("[a-f0-9]{40}", self.args.revision),
            "Full candidate commit required",
        )
        for name, digest in [
            ("lambda.zip", self.args.code_sha),
            ("studio.tar.gz", self.args.site_sha),
        ]:
            require(sha(self.dir / name) == digest, "Candidate digest mismatch")
        with zipfile.ZipFile(self.dir / "lambda.zip") as z:
            require(
                "server/lambda.mjs" in z.namelist() and z.testzip() is None,
                "Invalid Lambda package",
            )
            require(
                sum(item.file_size for item in z.infolist()) < 250 * 1024 * 1024,
                "Runtime too large",
            )
        child(["node", str(TOOLS / "template.mjs"), str(self.template)])
        child(["node", "scripts/check-release.mjs", str(self.dir / "studio.tar.gz")])
        self.cf.validate_template(TemplateBody=self.template.read_text())
        try:
            self.cf.describe_stacks(StackName=self.name)
        except ClientError as err:
            if "does not exist" not in err.response["Error"]["Message"]:
                raise
        else:
            raise RuntimeError("Stack name already in use")
        orgs = neon("orgs", "list")
        require(
            len(orgs) == 1 and orgs[0]["plan"] == "free",
            "Expected a single Neon Free organization",
        )
        self.org = orgs[0]["id"]
        require(not self.projects(), "Staging project already exists")
        print(
            "Verified candidate, template, isolated namespace and Neon Free plan",
            flush=True,
        )

    def projects(self):
        return [
            p
            for p in neon("projects", "list", "--org-id", self.org)
            if p["name"] == self.name
        ]

    def start_watchdog(self):
        # The independent process gets only this temporary session. Never
        # serialize the credentials in run.json or put them on a command line.
        creds = self.aws.get_credentials().get_frozen_credentials()
        require(creds.token, "Temporary credentials required for teardown")
        env = {k: v for k, v in os.environ.items() if not k.startswith("AWS_")}
        env.update(
            AWS_ACCESS_KEY_ID=creds.access_key,
            AWS_SECRET_ACCESS_KEY=creds.secret_key,
            AWS_SESSION_TOKEN=creds.token,
            PYTHONDONTWRITEBYTECODE="1",
        )
        with (self.dir / "expiry.log").open("w") as log:
            subprocess.Popen(
                [
                    sys.executable,
                    "-u",
                    str(TOOLS / "watchdog.py"),
                    str(self.dir),
                    self.data["run"],
                ],
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=log,
                start_new_session=os.name != "nt",
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
            )

    def provision(self):
        expiry = dt.datetime.now(UTC) + dt.timedelta(minutes=75)
        end = schedule_end(expiry)
        rid = secrets.token_hex(8)
        self.record(
            stack=self.name,
            account=self.account,
            org=self.org,
            run=rid,
            expires=end,
            commit=self.args.revision,
            code=self.args.code_sha,
            site=self.args.site_sha,
            template=sha(self.template),
        )
        self.start_watchdog()
        tags = [
            {"Key": k, "Value": v}
            for k, v in [
                ("Purpose", "SyntheticStaging"),
                ("Run", rid),
                ("Expires", end),
                ("Owner", "Studio"),
            ]
        ]
        print("Creating isolated database", flush=True)
        neon(
            "projects",
            "create",
            "--name",
            self.name,
            "--org-id",
            self.org,
            "--region-id",
            "aws-" + REGION,
            "--pg-version",
            "17",
            "--database",
            "neondb",
            "--cu",
            "0.25",
            "--no-secrets",
            raw=True,
        )
        projects = self.projects()
        require(
            len(projects) == 1 and projects[0]["region_id"] == "aws-" + REGION,
            "Unexpected staging database",
        )
        project = projects[0]["id"]
        self.record(project=project)
        direct = neon("connection-string", "--project-id", project, raw=True)
        require(direct.startswith("postgres"), "Missing direct staging connection")
        roles = fixture("init", url=direct)
        values = {
            **roles,
            **{k: secrets.token_hex(32) for k in ("auth", "gateway", "origin")},
        }
        secret = self.sm.create_secret(
            Name=self.name + "/runtime", SecretString=json.dumps(values), Tags=tags
        )
        self.record(secret=secret["ARN"])
        code = self.name + "-" + rid
        self.s3.create_bucket(
            Bucket=code, CreateBucketConfiguration={"LocationConstraint": REGION}
        )
        self.record(bucket=code)
        self.s3.put_bucket_tagging(Bucket=code, Tagging={"TagSet": tags})
        self.s3.put_bucket_versioning(
            Bucket=code, VersioningConfiguration={"Status": "Enabled"}
        )
        self.s3.put_public_access_block(
            Bucket=code,
            PublicAccessBlockConfiguration={
                "BlockPublicAcls": True,
                "IgnorePublicAcls": True,
                "BlockPublicPolicy": True,
                "RestrictPublicBuckets": True,
            },
        )
        with (self.dir / "lambda.zip").open("rb") as f:
            version = self.s3.put_object(
                Bucket=code, Key="lambda.zip", Body=f, ServerSideEncryption="AES256"
            )["VersionId"]
        self.gate = secrets.token_hex(32)
        parameters = {
            "CodeBucket": code,
            "CodeVersion": version,
            "GateDigest": hashlib.sha256(self.gate.encode()).hexdigest(),
            "Expires": str(int(expiry.timestamp() * 1000)),
            "ScheduleEnd": end,
        }
        result = self.cf.create_change_set(
            StackName=self.name,
            ChangeSetName="create-" + rid,
            ChangeSetType="CREATE",
            TemplateBody=self.template.read_text(),
            Capabilities=["CAPABILITY_IAM"],
            Tags=tags,
            Parameters=[
                {"ParameterKey": k, "ParameterValue": v} for k, v in parameters.items()
            ],
        )
        self.record(stack_id=result["StackId"], version=version)
        change = result["Id"]
        self.cf.get_waiter("change_set_create_complete").wait(
            ChangeSetName=change, WaiterConfig={"Delay": 4, "MaxAttempts": 45}
        )
        review = self.cf.describe_change_set(ChangeSetName=change)
        changes = [c["ResourceChange"] for c in review["Changes"]]
        expected = json.loads(self.template.read_text())["Resources"]
        require(
            not review.get("NextToken")
            and all(c["Action"] == "Add" for c in changes)
            and {c["LogicalResourceId"]: c["ResourceType"] for c in changes}
            == {k: v["Type"] for k, v in expected.items()},
            "Change set differs from the isolated create plan",
        )
        print(
            "Verified",
            len(changes),
            "additions, no updates or replacements. Starting CloudFormation.",
            flush=True,
        )
        self.cf.execute_change_set(ChangeSetName=change)
        self.cf.get_waiter("stack_create_complete").wait(
            StackName=result["StackId"], WaiterConfig={"Delay": 12, "MaxAttempts": 65}
        )
        stack = self.cf.describe_stacks(StackName=result["StackId"])["Stacks"][0]
        outputs = {o["OutputKey"]: o["OutputValue"] for o in stack["Outputs"]}
        self.record(outputs=outputs)
        self.publish(outputs["WebsiteBucket"])
        self.probe(outputs, values)

    def publish(self, bucket):
        files = []
        with tarfile.open(self.dir / "studio.tar.gz", "r:gz") as archive:
            for member in archive:
                if not member.isfile() or not member.name.startswith("dist/"):
                    continue
                name = member.name[5:]
                require(
                    ".." not in name and not name.startswith("/"), "Invalid asset key"
                )
                files.append((name, archive.extractfile(member).read()))

        def put(pair):
            name, body = pair
            mime = {
                ".js": "text/javascript",
                ".mjs": "text/javascript",
                ".css": "text/css",
                ".gz": "application/gzip",
                ".woff2": "font/woff2",
                ".html": "text/html",
            }.get(pathlib.Path(name).suffix, mimetypes.guess_type(name)[0])
            self.s3.put_object(
                Bucket=bucket,
                Key=name,
                Body=body,
                ContentType=mime or "application/octet-stream",
                CacheControl="no-store",
            )

        with ThreadPoolExecutor(max_workers=6) as workers:
            list(workers.map(put, files))
        print("Published", len(files), "private website objects", flush=True)

    def probe(self, outputs, values):
        from probe import smoke

        smoke(self, outputs, values, fixture)

    def clean(self):
        if not self.file.exists():
            return
        self.data = json.loads(self.file.read_text())
        d = self.data
        require(
            d["stack"] == self.name
            and d["commit"] == self.args.revision
            and d["account"] == self.account
            and re.fullmatch("udbhavi-stg-[a-f0-9]{7}", self.name)
            and re.fullmatch("[a-f0-9]{16}", d["run"]),
            "Teardown identity mismatch",
        )
        self.org = d["org"]
        failures = []
        for name in ("stack", "secret", "code", "project"):
            try:
                getattr(self, "clean_" + name)()
            except Exception as error:  # noqa: BLE001 - finish every independent cleanup
                print(
                    "Cleanup needs attention:", name, type(error).__name__, flush=True
                )
                failures.append(name)
        self.record(cleanup_failures=failures)
        require(not failures, "Incomplete staging cleanup")
        print("Verified staging teardown", flush=True)

    def clean_stack(self):
        sid = self.data.get("stack_id")
        if not sid:
            return
        require(
            sid.startswith(
                "arn:aws:cloudformation:"
                + REGION
                + ":"
                + self.account
                + ":stack/"
                + self.name
                + "/"
            ),
            "Wrong stack",
        )
        cf = self.cf
        stack = cf.describe_stacks(StackName=sid)["Stacks"][0]
        if stack["StackStatus"] == "DELETE_COMPLETE":
            return
        if stack["StackStatus"] != "REVIEW_IN_PROGRESS":
            require(
                {"Key": "Run", "Value": self.data["run"]} in stack["Tags"],
                "Run tag mismatch",
            )
        if stack["StackStatus"] != "CREATE_COMPLETE":
            for e in cf.describe_stack_events(StackName=sid)["StackEvents"]:
                if e["ResourceStatus"].endswith("FAILED"):
                    print(
                        "Failed resource:",
                        e["LogicalResourceId"],
                        e["ResourceStatus"],
                        flush=True,
                    )
        if "outputs" in self.data:
            bucket = cf.describe_stack_resource(
                StackName=sid, LogicalResourceId="Site"
            )["StackResourceDetail"]["PhysicalResourceId"]
            require(
                bucket == self.data["outputs"]["WebsiteBucket"], "Wrong website bucket"
            )
            for page in self.s3.get_paginator("list_objects_v2").paginate(
                Bucket=bucket, ExpectedBucketOwner=self.account
            ):
                keys = [{"Key": i["Key"]} for i in page.get("Contents", [])]
                if keys:
                    self.s3.delete_objects(
                        Bucket=bucket,
                        Delete={"Objects": keys},
                        ExpectedBucketOwner=self.account,
                    )
        cf.delete_stack(StackName=sid)
        print("Removing staging distribution and stack", flush=True)
        cf.get_waiter("stack_delete_complete").wait(
            StackName=sid, WaiterConfig={"Delay": 15, "MaxAttempts": 100}
        )
        require(
            cf.describe_stacks(StackName=sid)["Stacks"][0]["StackStatus"]
            == "DELETE_COMPLETE",
            "Stack remains",
        )

    def clean_secret(self):
        arn = self.data.get("secret")
        if not arn:
            return
        require(
            arn.startswith(
                "arn:aws:secretsmanager:"
                + REGION
                + ":"
                + self.account
                + ":secret:"
                + self.name
                + "/runtime-"
            ),
            "Wrong secret",
        )
        try:
            require(
                {"Key": "Run", "Value": self.data["run"]}
                in self.sm.describe_secret(SecretId=arn)["Tags"],
                "Wrong secret tag",
            )
            self.sm.delete_secret(SecretId=arn, ForceDeleteWithoutRecovery=True)
            for _ in range(20):
                time.sleep(3)
                self.sm.describe_secret(SecretId=arn)
            raise RuntimeError("Secret removal pending")
        except self.sm.exceptions.ResourceNotFoundException:
            pass

    def clean_code(self):
        bucket = self.data.get("bucket")
        if not bucket:
            return
        require(bucket == self.name + "-" + self.data["run"], "Wrong code bucket")
        try:
            args = {"Bucket": bucket, "ExpectedBucketOwner": self.account}
            objects = self.s3.list_object_versions(**args)
            for entry in objects.get("Versions", []) + objects.get("DeleteMarkers", []):
                require(entry["Key"] == "lambda.zip", "Unknown object")
                self.s3.delete_object(
                    **args, Key="lambda.zip", VersionId=entry["VersionId"]
                )
            self.s3.delete_bucket(**args)
            self.s3.get_waiter("bucket_not_exists").wait(Bucket=bucket)
        except self.s3.exceptions.NoSuchBucket:
            pass

    def clean_project(self):
        project = self.data.get("project")
        if not project:
            return
        rows = self.projects()
        if not rows:
            return
        require(
            len(rows) == 1
            and rows[0]["id"] == project
            and rows[0]["region_id"] == "aws-" + REGION,
            "Wrong project",
        )
        neon("projects", "delete", project, raw=True)
        require(not self.projects(), "Staging project remains")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["plan", "run", "clean"])
    parser.add_argument("directory", type=pathlib.Path)
    parser.add_argument("revision")
    parser.add_argument("--code-sha")
    parser.add_argument("--site-sha")
    parser.add_argument("--mfa-file", type=pathlib.Path)
    args = parser.parse_args()
    try:
        stage = Stage(args)
        if args.action == "clean":
            stage.clean()
        else:
            stage.preflight()
            if args.action == "run":
                try:
                    stage.provision()
                finally:
                    stage.clean()
    except Exception as error:  # noqa: BLE001 - never log raw provider exceptions
        print(
            "Staging stopped:",
            type(error).__name__,
            str(error)
            if type(error) is RuntimeError
            else error.response["Error"]["Code"]
            if isinstance(error, ClientError)
            else "",
            flush=True,
        )
        sys.exit(1)
