"""End-to-end checks with no customer data, mail delivery or inference."""

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def smoke(stage, outputs, values, fixture, *, expect_bedrock=False):
    origin = outputs["Origin"]
    if not re.fullmatch(r"https://[a-z0-9]+\.cloudfront\.net", origin):
        raise RuntimeError("Unexpected CloudFront domain")
    opener = urllib.request.build_opener(NoRedirect())
    timings = []

    def call(
        path,
        body=None,
        cookie=None,
        expected=200,
        gate=True,
        endpoint=origin,
        source=origin,
    ):
        headers = {"Origin": source, "Accept": "application/json"}
        if gate:
            headers["X-Studio-Stage"] = stage.gate
        if cookie:
            headers["Cookie"] = cookie
        if body is not None:
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(
            endpoint + path,
            headers=headers,
            data=json.dumps(body).encode() if body is not None else None,
        )
        start = time.monotonic()
        try:
            response = opener.open(req, timeout=55)
        except urllib.error.HTTPError as e:
            response = e
        with response:
            data = response.read()
            ms = round((time.monotonic() - start) * 1000)
            route = re.sub(r"/projects/[^/]+", "/projects/:id", path)
            print(route, response.status, ms, "ms", len(data), "bytes", flush=True)
            timings.append(
                {"route": route, "status": response.status, "ms": ms, "size": len(data)}
            )
            if response.status != expected:
                raise RuntimeError("Unexpected response for " + route)
            if expected != 200:
                return
            if path.startswith("/api/") and "no-store" not in response.headers.get(
                "Cache-Control", ""
            ):
                raise RuntimeError("Missing cache protection")
            if path == "/api/preview":
                layout = json.loads(
                    urllib.parse.unquote(response.headers["X-Studio-Layout"])
                )
                if not data.startswith(b"%PDF-") or layout["pages"] < 1:
                    raise RuntimeError("Invalid PDF")
                return
            if path == "/":
                if b"/assets/" not in data:
                    raise RuntimeError("Missing app shell")
                return
            return json.loads(data)

    try:
        call("/", gate=False, expected=403)
        call(
            "/health",
            gate=False,
            expected=403,
            endpoint="https://"
            + outputs["Gateway"]
            + ".execute-api.ap-southeast-1.amazonaws.com/test",
        )
        # DNS, API keys and usage plans can propagate after stack creation.
        for attempt in range(7):
            try:
                if call("/health")["status"] == "ok":
                    break
            except (RuntimeError, urllib.error.URLError):
                if attempt == 6:
                    raise
                time.sleep(8)
        call("/")
        call("/api/auth/code", {}, expected=403)
        if call("/api/session")["account"] is not None:
            raise RuntimeError("Anonymous account")
        call("/api/preview", {}, expected=401)

        def login():
            return fixture(
                "login", api=values["api"], origin=origin, auth=values["auth"]
            )["cookie"]

        first = login()
        welcome = call("/api/session", cookie=first)
        if welcome["bedrock"] is not expect_bedrock or welcome["visualReview"] or not welcome["account"]:
            raise RuntimeError("Unexpected session")
        path = "/api/projects/" + welcome["projects"][0]["id"]
        original = call(path, cookie=first)
        call("/api/preview", original["resume"], first)
        call("/api/preview", original["resume"], first)
        call(
            "/api/preview",
            original["resume"],
            first,
            403,
            source="https://other.example.org",
        )
        edit = {
            "type": "save",
            "version": original["version"],
            "rowRevision": original["rowRevision"],
            "resume": {**original["resume"], "role": "Synthetic staging check"},
        }
        saved = call(path, edit, first)
        call(path, edit, first, 409)
        if call(path, cookie=first)["resume"]["role"] != edit["resume"]["role"]:
            raise RuntimeError("Lost edit")
        call("/api/preview", saved["resume"], first)
        call("/api/account/export", cookie=first)
        second = login()
        call("/api/session", cookie=second)
        call(path, cookie=second, expected=404)
        call("/api/account/logout", {}, first)
        call(path, cookie=first, expected=401)
        call("/api/preview", saved["resume"], first, 401)
        cleanup = stage.aws.client("lambda").invoke(
            FunctionName=stage.name + "-cleanup", Payload=b"{}"
        )
        if (
            cleanup.get("FunctionError")
            or not json.load(cleanup["Payload"])["acquired"]
        ):
            raise RuntimeError("Cleanup invocation failed")
        stage.record(smoke="passed")
        print("Synthetic staging checks passed", flush=True)
    finally:
        stage.record(requests=timings)
