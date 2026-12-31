"""Build metadata and release promotion. Only stdlib and the runner's AWS CLI."""

import base64
import hashlib
import json
import mimetypes
import os
import re
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
import urllib.parse
from pathlib import Path

FUNCTIONS = ("preview", "api", "cleanup")


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(digest):
    return base64.b64encode(bytes.fromhex(digest)).decode()


def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":")).encode()


def read_site(path):
    files, sql = {}, {}
    with tarfile.open(path, "r:gz") as archive:
        for entry in archive:
            if entry.isdir():
                continue
            require(entry.isfile(), "Links and special files are forbidden")
            if re.fullmatch(r"server/[0-9]+-[a-z0-9-]+\.sql", entry.name):
                require(entry.name not in sql, "Duplicate migration")
                sql[entry.name] = sha(
                    archive.extractfile(entry).read().replace(b"\r\n", b"\n")
                )
            elif entry.name.startswith("dist/"):
                key = entry.name[5:]
                require(
                    re.fullmatch(r"[a-zA-Z0-9_-][a-zA-Z0-9_./-]*", key)
                    and ".." not in key
                    and "//" not in key
                    and key not in files,
                    "Unexpected website entry",
                )
                files[key] = archive.extractfile(entry).read()
    require(sql and b"/assets/" in files.get("index.html", b""), "Incomplete release")
    return files, sha(canonical(sql))


class Candidate:
    def __init__(self, code, site):
        self.code, self.site = code, site
        self.files, schema = read_site(site)
        self.manifest = {
            "commit": os.environ["GITHUB_SHA"],
            "run": os.environ["GITHUB_RUN_ID"],
            "code": sha(code.read_bytes()),
            "site": sha(site.read_bytes()),
            "schema": schema,
        }

    def verify(self):
        require(
            os.environ["MANIFEST"] == canonical(self.manifest).decode(),
            "Wrong run, commit, package digest or migrations",
        )


def aws(service, operation, *args):
    # Discard raw CLI errors and responses. Some Lambda APIs return configuration.
    result = subprocess.run(
        [
            "aws",
            service,
            operation,
            *args,
            "--output",
            "json",
            "--region",
            "ap-southeast-1",
            "--no-cli-pager",
        ],
        check=False,
        timeout=110,
        capture_output=True,
    )
    require(result.returncode == 0, f"AWS {service} {operation} failed")
    return json.loads(result.stdout or b"{}")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check_social(target):
    origin = "https://stage.udbhavi.in" if target == "staging" else "https://udbhavi.in"
    opener = urllib.request.build_opener(NoRedirect())

    def call(path, status, data=None, source=origin):
        request = urllib.request.Request(
            origin + path, data=data,
            headers={"Origin": source, "Content-Type": "application/json"},
        )
        try:
            response = opener.open(request, timeout=30)
        except urllib.error.HTTPError as exc:
            response = exc
        with response:
            require(response.status == status, "Social check failed on " + path.split("?")[0])
            return response.headers, response.read()

    hosts = {"google": "accounts.google.com", "github": "github.com", "linkedin": "www.linkedin.com"}
    auth = json.loads(call("/api/session", 200)[1])["auth"]
    require(auth == {"email": True, "localMail": False, "providers": list(hosts)},
            "Unexpected sign-in options")
    call("/api/auth/social", 403, b"{}", "https://other.udbhavi.in")
    for provider, host in hosts.items():
        time.sleep(1)
        headers, body = call("/api/auth/social", 200, canonical({"provider": provider}))
        url = urllib.parse.urlsplit(json.loads(body)["url"])
        query = urllib.parse.parse_qs(url.query)
        path = "/api/auth/callback/" + provider
        require(url.scheme == "https" and url.netloc == host and query.get("state")
                and query.get("client_id") and query.get("redirect_uri") == [origin + path]
                and headers.get("Set-Cookie"), "Unexpected authorization redirect for " + provider)
        headers, _ = call(path + "?error=access_denied", 302)
        require(headers.get("Location", "").startswith(origin + "/?signin=retry")
                and not any("__Host-studio.session=" in cookie
                            for cookie in headers.get_all("Set-Cookie", [])),
                "Unsafe callback for " + provider)
        print("Verified redirect and invalid callback for", provider, flush=True)


def probe(origin, token, index, public_origin=None, *, baseline=False):
    opener = urllib.request.build_opener(NoRedirect())

    def call(path, status, data=None, viewer=None):
        request = urllib.request.Request(
            origin + path,
            data=data,
            headers={
                "Origin": viewer or origin,
                "X-Studio-Stage": token,
                "Content-Type": "application/json",
            },
        )
        try:
            response = opener.open(request, timeout=20)
        except urllib.error.HTTPError as exc:
            response = exc
        with response:
            # During the first domain cutover the old preview alias still
            # requires the distribution origin. Never relax the candidate check.
            if baseline and viewer and response.status == 403 and path == "/api/preview":
                return call(path, status, data)
            require(response.status == status, "Unexpected response for " + path)
            return response.read()

    require(json.loads(call("/health", 200))["status"] == "ok", "Unhealthy API")
    require(
        json.loads(call("/api/session", 200))["account"] is None, "Unexpected session"
    )
    call("/api/preview", 401, b"{}", public_origin)
    if index is not None:
        require(sha(call("/", 200)) == index, "Wrong site entry point")


class Delivery:
    def __init__(self):
        env, account = os.environ["TARGET"], os.environ["ACCOUNT"]
        require(
            env in ("staging", "production") and re.fullmatch("[0-9]{12}", account),
            "Invalid environment",
        )
        self.name = "udbhavi-" + env
        self.account = account
        self.site = self.name + "-site-" + account
        self.bucket = self.name + "-releases-" + account
        self.prefix = "builds/{}/{}/{}/".format(
            os.environ["GITHUB_SHA"],
            os.environ["GITHUB_RUN_ID"],
            os.environ["GITHUB_RUN_ATTEMPT"],
        )

    def identity(self):
        caller = aws("sts", "get-caller-identity")
        require(
            caller["Account"] == self.account
            and caller["Arn"].startswith(
                f"arn:aws:sts::{self.account}:assumed-role/{self.name}-github/"
            ),
            "Wrong AWS session",
        )
        print("Verified temporary role for", self.name, flush=True)

    def s3(self, operation, bucket, *args):
        return aws(
            "s3api",
            operation,
            "--bucket",
            bucket,
            "--expected-bucket-owner",
            self.account,
            *args,
        )

    def put(self, bucket, key, path, digest):
        mime = {".js": "text/javascript", ".gz": "application/gzip"}.get(
            path.suffix,
            mimetypes.guess_type(path.name)[0] or "application/octet-stream",
        )
        result = self.s3(
            "put-object",
            bucket,
            "--key",
            key,
            "--body",
            str(path),
            "--content-type",
            mime,
            "--cache-control",
            "no-store",
            "--checksum-sha256",
            encoded(digest),
            "--server-side-encryption",
            "AES256",
            *(
                ["--if-none-match", "*"]
                if bucket == self.bucket
                or (key == "index.html" and self.previous_digest is None)
                else []
            ),
        )
        require(
            result.get("VersionId") not in (None, "null")
            and result.get("ChecksumSHA256") == encoded(digest),
            "Unverified S3 upload",
        )
        return result["VersionId"]

    def record(self, data):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "manifest.json"
            path.write_bytes(canonical(data))
            self.put(self.bucket, self.prefix + path.name, path, sha(path.read_bytes()))

    def alias(self, fn):
        result = aws("lambda", "get-alias", "--function-name", fn, "--name", "live")
        require(
            not result.get("RoutingConfig", {}).get("AdditionalVersionWeights"),
            "Weighted alias requires operator review",
        )
        return result

    def switch(self, name, revision, version):
        result = aws(
            "lambda",
            "update-alias",
            "--function-name",
            name,
            "--name",
            "live",
            "--revision-id",
            revision,
            "--function-version",
            version,
        )
        require(result["FunctionVersion"] == version, "Alias update failed")

    def publish(self, name, version, digest):
        versions = aws(
            "lambda",
            "list-versions-by-function",
            "--function-name",
            name,
            "--query",
            "Versions[].{v:Version,h:CodeSha256,r:RevisionId,d:Description}",
        )
        latest = next(v for v in versions if v["v"] == "$LATEST")
        published = max(
            (v for v in versions if v["v"].isdigit()), key=lambda v: int(v["v"])
        )
        if latest["h"] == published["h"] == encoded(digest):
            if latest["d"] == published["d"]:
                return published["v"]
            # Changing the staging OAuth secret version updates the configuration
            # of $LATEST only. Pin that configuration even when the ZIP is identical.
            result = aws(
                "lambda",
                "publish-version",
                "--function-name",
                name,
                "--code-sha256",
                latest["h"],
                "--revision-id",
                latest["r"],
                "--query",
                "{v:Version,h:CodeSha256,d:Description}",
            )
            require(
                result["v"].isdigit()
                and result["h"] == latest["h"]
                and result["d"] == latest["d"],
                "Wrong Lambda configuration version",
            )
            return result["v"]
        result = aws(
            "lambda",
            "update-function-code",
            "--function-name",
            name,
            "--publish",
            "--revision-id",
            latest["r"],
            "--s3-bucket",
            self.bucket,
            "--s3-key",
            self.prefix + "lambda.zip",
            "--s3-object-version",
            version,
            "--query",
            "{v:Version,h:CodeSha256}",
        )
        require(
            result["v"].isdigit() and result["h"] == encoded(digest),
            "Wrong Lambda version",
        )
        return result["v"]

    def configure(self, schema):
        stack = aws("cloudformation", "describe-stacks", "--stack-name", self.name)[
            "Stacks"
        ][0]
        require(
            stack["StackStatus"] in ("CREATE_COMPLETE", "UPDATE_COMPLETE"),
            "Unstable stack",
        )
        outputs = {x["OutputKey"]: x["OutputValue"] for x in stack["Outputs"]}
        self.origin = outputs["Origin"]
        self.public_origin = outputs.get("PublicOrigin")
        expected = (
            "https://stage.udbhavi.in"
            if self.name == "udbhavi-staging"
            else "https://udbhavi.in"
        )
        require(
            re.fullmatch(r"https://[a-z0-9]+\.cloudfront\.net", self.origin)
            and self.public_origin in (None, expected)
            and outputs["WebsiteBucket"] == self.site,
            "Unexpected target",
        )
        require(
            outputs["SchemaDigest"] == schema,
            "Apply and verify compatible migrations first",
        )
        for bucket in (self.site, self.bucket):
            require(
                self.s3("get-bucket-versioning", bucket).get("Status") == "Enabled",
                "Versioning required",
            )
        self.token = aws(
            "secretsmanager", "get-secret-value", "--secret-id", self.name + "/probe"
        )["SecretString"]
        require(re.fullmatch("[a-f0-9]{64}", self.token), "Invalid probe credential")

    def health(self, index, *, baseline=False):
        for attempt in range(4):
            try:
                probe(self.origin, self.token, index, self.public_origin, baseline=baseline)
                return
            except (RuntimeError, OSError, ValueError, KeyError):
                if attempt == 3:
                    raise
                time.sleep(5)

    def snapshot(self):
        result = self.s3("list-object-versions", self.site)
        return {
            x["Key"]: x["VersionId"]
            for x in result.get("Versions", [])
            if x["IsLatest"]
        }

    def restore(self, key, version):
        self.s3(
            "copy-object",
            self.site,
            "--key",
            key,
            "--copy-source",
            f"{self.site}/{key}?versionId={version}",
            "--expected-source-bucket-owner",
            self.account,
        )

    def rollback(self, old, new, previous, touched):
        errors = []
        for fn, alias in old.items():
            try:
                current = self.alias(fn)
                if current["FunctionVersion"] != alias["FunctionVersion"]:
                    require(
                        current["FunctionVersion"] == new[fn], "Concurrent deployment"
                    )
                    self.switch(fn, current["RevisionId"], alias["FunctionVersion"])
            except Exception:  # noqa: BLE001 - attempt every remaining recovery action
                errors.append(fn)
        for key in touched:
            if key not in previous:
                continue  # Leave unreferenced new assets for already-open tabs.
            try:
                self.restore(key, previous[key])
            except Exception:  # noqa: BLE001 - attempt every remaining recovery action
                errors.append(key)
        require(not errors, "Rollback incomplete. Inspect saved release manifest")
        self.health(self.previous_digest, baseline=True)
        print(
            "Restored previous aliases and website. Recovery checks passed.", flush=True
        )

    def promote(self, candidate):
        candidate.verify()
        manifest, files = candidate.manifest, candidate.files
        self.configure(manifest["schema"])
        previous = self.snapshot()
        self.previous_digest = None
        if "index.html" not in previous:
            # Give the first deployment a safe rollback destination too.
            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "index.html"
                path.write_bytes(
                    b"<!doctype html><title>Studio</title>Studio is currently unavailable."
                )
                previous["index.html"] = self.put(
                    self.site, "index.html", path, sha(path.read_bytes())
                )
        if "index.html" in previous:
            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "index.html"
                self.s3(
                    "get-object",
                    self.site,
                    "--key",
                    "index.html",
                    "--version-id",
                    previous["index.html"],
                    str(path),
                )
                self.previous_digest = sha(path.read_bytes())
        self.health(self.previous_digest, baseline=True)
        old = {
            self.name + "-" + key: self.alias(self.name + "-" + key)
            for key in FUNCTIONS
        }
        code = self.put(
            self.bucket, self.prefix + "lambda.zip", candidate.code, manifest["code"]
        )
        site = self.put(
            self.bucket, self.prefix + "studio.tar.gz", candidate.site, manifest["site"]
        )
        new = {fn: self.publish(fn, code, manifest["code"]) for fn in old}
        self.record(
            {
                **manifest,
                "codeVersion": code,
                "siteVersion": site,
                "next": new,
                "previous": {fn: a["FunctionVersion"] for fn, a in old.items()},
                "objects": {k: previous[k] for k in files if k in previous},
            }
        )
        print("Saved recovery manifest under", self.prefix, flush=True)
        touched = []
        try:
            for fn, alias in old.items():
                if new[fn] != alias["FunctionVersion"]:
                    self.switch(fn, alias["RevisionId"], new[fn])
            self.health(self.previous_digest)
            if os.environ.get("CHECK_SOCIAL") == "true":
                check_social(os.environ["TARGET"])
            with tempfile.TemporaryDirectory() as directory:
                for key in sorted(files, key=lambda k: k == "index.html"):
                    path = Path(directory) / Path(key).name
                    path.write_bytes(files[key])
                    touched.append(key)
                    self.put(self.site, key, path, sha(files[key]))
            self.health(sha(files["index.html"]))
            require(
                all(
                    self.alias(fn)["FunctionVersion"] == version
                    for fn, version in new.items()
                ),
                "Unexpected live version",
            )
        except BaseException:
            print("Promotion failed. Restoring previous release.", flush=True)
            self.rollback(old, new, previous, touched)
            raise
        print("Promotion verified for", self.name)


def main(command):
    if command == "manifest":
        print(
            "manifest="
            + canonical(
                Candidate(Path("output/lambda.zip"), Path("studio.tar.gz")).manifest
            ).decode()
        )
        return
    if command == "identity":
        Delivery().identity()
        return
    candidate = Candidate(Path("candidate/lambda.zip"), Path("candidate/studio.tar.gz"))
    candidate.verify()
    if command == "promote":
        delivery = Delivery()
        delivery.identity()
        delivery.promote(candidate)
    else:
        require(command == "verify", "Unknown command")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        main(sys.argv[1])
    except Exception as exc:  # noqa: BLE001 - sanitize all failures
        # Never print raw SDK output, environment or HTTP bodies.
        print(
            str(exc) if type(exc) is RuntimeError else type(exc).__name__,
            file=sys.stderr,
        )
        sys.exit(1)
