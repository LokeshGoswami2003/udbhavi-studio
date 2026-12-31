import contextlib
import io
import os
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import release as r


class Harness(r.Delivery):
    def __init__(self):
        super().__init__()
        self.before = {"index.html": "old", "reader/core.js": "old-core"}
        self.live = {self.name + "-" + k: "1" for k in r.FUNCTIONS}
        self.uploads, self.restored, self.probes = [], [], []
        self.fail_at = None

    def configure(self, schema):
        pass

    def snapshot(self):
        return self.before.copy()

    def alias(self, fn):
        return {"FunctionVersion": self.live[fn], "RevisionId": "r" + self.live[fn]}

    def switch(self, fn, revision, version):
        r.require(revision == "r" + self.live[fn], "Wrong revision")
        self.live[fn] = version
        if self.fail_at == fn and version == "2":
            raise RuntimeError("Lost response")

    def publish(self, fn, code, digest):
        return "2"

    def put(self, bucket, key, path, digest):
        r.require(r.sha(path.read_bytes()) == digest, "Wrong upload checksum")
        self.uploads.append(key)
        if self.fail_at == key:
            raise RuntimeError("Website upload")
        return "uploaded"

    def s3(self, operation, bucket, *args):
        r.require(operation == "get-object", "Unexpected operation")
        Path(args[-1]).write_bytes(b"baseline")

    def record(self, data):
        self.saved = data
        r.require(set(self.live.values()) == {"1"}, "Missing recovery data")

    def restore(self, key, version):
        self.restored.append((key, version))

    def health(self, index, *, baseline=False):
        self.probes.append(index)
        if len(self.probes) == self.fail_at:
            raise RuntimeError("Unhealthy")


class Tests(unittest.TestCase):
    def setUp(self):
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        env = patch.dict(
            os.environ,
            TARGET="staging",
            ACCOUNT="0" * 12,
            GITHUB_SHA="b" * 40,
            GITHUB_RUN_ID="123",
            GITHUB_RUN_ATTEMPT="2",
        )
        env.start()
        self.addCleanup(env.stop)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.site = Path(tmp.name) / "studio.tar.gz"
        self.code = Path(tmp.name) / "lambda.zip"
        self.code.write_bytes(b"code")
        self.package()
        self.c = r.Candidate(self.code, self.site)
        os.environ["MANIFEST"] = r.canonical(self.c.manifest).decode()
        self.d = Harness()

    def package(self, asset="assets/new.js"):
        with tarfile.open(self.site, "w:gz") as tar:
            for key, body in [
                ("server/001-studio.sql", b"create"),
                ("dist/index.html", b"/assets/new.js"),
                ("dist/reader/core.js", b"core"),
                ("dist/" + asset, b"new"),
            ]:
                data = tarfile.TarInfo(key)
                data.size = len(body)
                tar.addfile(data, io.BytesIO(body))

    def test_success(self):
        self.d.promote(self.c)
        self.assertEqual(set(self.d.live.values()), {"2"})
        self.assertEqual(self.d.uploads[-1], "index.html")
        self.assertEqual(self.d.saved["objects"], self.d.before)
        self.assertEqual(self.d.probes[-1], r.sha(self.c.files["index.html"]))

    def test_wrong_code_run_or_commit(self):
        for key in ("run", "commit", "code", "site", "schema"):
            with (
                self.subTest(key=key),
                patch.dict(
                    os.environ,
                    MANIFEST=r.canonical({**self.c.manifest, key: "other"}).decode(),
                ),
                self.assertRaises(RuntimeError),
            ):
                self.d.promote(self.c)
        self.assertFalse(self.d.uploads)

    def test_unsafe_entry(self):
        self.package("../unsafe")
        with self.assertRaises(RuntimeError):
            r.Candidate(self.code, self.site)

    def test_rollback(self):
        for fault in ("udbhavi-staging-api", 2, "reader/core.js", "index.html", 3):
            with self.subTest(fault=fault):
                d = Harness()
                d.fail_at = fault
                with self.assertRaises(RuntimeError):
                    d.promote(self.c)
                self.assertEqual(set(d.live.values()), {"1"})
                self.assertEqual(d.probes[-1], r.sha(b"baseline"))
                if fault == 3:
                    self.assertEqual(
                        d.restored,
                        [("reader/core.js", "old-core"), ("index.html", "old")],
                    )

    def test_first_release_failure(self):
        self.d.before = {}
        self.d.fail_at = 3
        with self.assertRaises(RuntimeError):
            self.d.promote(self.c)
        self.assertEqual(self.d.restored, [("index.html", "uploaded")])

    def test_baseline_failure(self):
        self.d.fail_at = 1
        with self.assertRaises(RuntimeError):
            self.d.promote(self.c)
        self.assertFalse(self.d.uploads)

    def test_bad_identity(self):
        with (
            patch(
                "release.aws",
                return_value={
                    "Account": "0" * 12,
                    "Arn": "arn:aws:sts::"
                    + "0" * 12
                    + ":assumed-role/udbhavi-production-github/test",
                },
            ),
            self.assertRaises(RuntimeError),
        ):
            self.d.identity()

    def test_schema_mismatch(self):
        stack = {
            "StackStatus": "CREATE_COMPLETE",
            "Outputs": [
                {"OutputKey": k, "OutputValue": v}
                for k, v in {
                    "Origin": "https://abc.cloudfront.net",
                    "WebsiteBucket": self.d.site,
                    "SchemaDigest": "old",
                }.items()
            ],
        }
        with patch("release.aws", return_value={"Stacks": [stack]}) as cli:
            with self.assertRaisesRegex(RuntimeError, "migrations"):
                r.Delivery().configure("different")
            self.assertEqual(cli.call_count, 1)

    def test_configuration_only_publish(self):
        digest = r.sha(b"code")
        latest = {"v": "$LATEST", "r": "revision", "h": r.encoded(digest), "d": "new"}
        previous = {**latest, "v": "2", "d": "old"}
        current = {**latest, "v": "3"}
        with patch("release.aws", return_value=[latest, current]) as cli:
            self.assertEqual(r.Delivery().publish("fn", "version", digest), "3")
            self.assertEqual(cli.call_count, 1)
        with patch("release.aws", side_effect=[[latest, previous], current]) as cli:
            self.assertEqual(r.Delivery().publish("fn", "version", digest), "3")
            args = cli.call_args.args
            self.assertEqual(args[:2], ("lambda", "publish-version"))
            self.assertEqual(args[args.index("--revision-id") + 1], "revision")
            self.assertEqual(args[args.index("--code-sha256") + 1], latest["h"])
        with (
            patch("release.aws", side_effect=[[latest, previous], previous]),
            self.assertRaisesRegex(RuntimeError, "configuration"),
        ):
            r.Delivery().publish("fn", "version", digest)

    def test_domain_probe_keeps_credentials_on_distribution(self):
        distribution = "https://test.cloudfront.net"
        origin = "https://stage.udbhavi.in"
        requests = []

        def respond(req, timeout):
            requests.append(req)
            content = {
                "/health": b'{"status":"ok"}',
                "/api/session": b'{"account":null}',
                "/api/preview": b"{}",
                "/": b"index",
            }
            result = io.BytesIO(content[req.selector])
            result.status = 200
            if req.selector == "/api/preview":
                result.status = 403 if req.get_header("Origin") == origin else 401
            return result

        with patch("release.urllib.request.build_opener") as opener:
            opener.return_value.open.side_effect = respond
            r.probe(distribution, "probe", r.sha(b"index"), origin, baseline=True)
            self.assertEqual(
                [q.get_header("Origin") for q in requests if q.data],
                [origin, distribution],
            )
            with self.assertRaisesRegex(RuntimeError, "/api/preview"):
                r.probe(distribution, "probe", None, origin)
            for q in requests:
                self.assertEqual(q.host, "test.cloudfront.net")
                self.assertEqual(q.get_header("X-studio-stage"), "probe")

    def test_wrong_domain_rejected_before_loading_secret(self):
        outputs = {
            "Origin": "https://test.cloudfront.net",
            "WebsiteBucket": self.d.site,
            "PublicOrigin": "https://udbhavi.in",
            "SchemaDigest": "schema",
        }
        stack = {
            "StackStatus": "UPDATE_COMPLETE",
            "Outputs": [{"OutputKey": k, "OutputValue": v} for k, v in outputs.items()],
        }
        with patch("release.aws", return_value={"Stacks": [stack]}) as cli:
            with self.assertRaisesRegex(RuntimeError, "Unexpected target"):
                r.Delivery().configure("schema")
            self.assertEqual(cli.call_count, 1)

    def test_publish_digest(self):
        with (
            patch(
                "release.aws",
                side_effect=[
                    [{"v": "$LATEST", "h": "x", "r": "rev"}, {"v": "1", "h": "x"}],
                    {"v": "2", "h": "wrong"},
                ],
            ),
            self.assertRaisesRegex(RuntimeError, "Wrong Lambda"),
        ):
            r.Delivery().publish("fn", "version", "a" * 64)
