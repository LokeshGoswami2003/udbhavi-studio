"""Independent local backstop if an operator interrupts the foreground run."""

import datetime as dt
import json
import pathlib
import subprocess
import sys
import time

directory = pathlib.Path(sys.argv[1]).resolve()
record = directory / "run.json"
started = time.monotonic()
while time.monotonic() - started < 6000:
    if record.exists():
        run = json.loads(record.read_text())
        if run["run"] != sys.argv[2]:
            sys.exit("Run changed. Refusing to clean a different staging session.")
        if run.get("cleanup_failures") == []:
            print("Normal teardown verified", flush=True)
            break
        deadline = dt.datetime.fromisoformat(run["expires"])
        if dt.datetime.now(dt.UTC) >= deadline:
            print(
                "Expiry reached. Checking the recorded staging resources.", flush=True
            )
            sys.exit(
                subprocess.call(
                    [
                        sys.executable,
                        "-u",
                        str(pathlib.Path(__file__).with_name("run.py")),
                        "clean",
                        str(directory),
                        run["commit"],
                    ]
                )
            )
    time.sleep(15)
else:
    sys.exit("Missing or invalid expiry record")
