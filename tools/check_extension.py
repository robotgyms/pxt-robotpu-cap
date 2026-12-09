#!/usr/bin/env python3
"""MakeCode extension review checklist — the automatable parts of
https://makecode.com/extensions/approval.

FAIL = must fix before submission; WARN = reviewer will notice.
Run: python3 tools/check_extension.py [--warn-only]
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

fails, warns, oks = [], [], []


def fail(msg):
    fails.append(msg)


def ok(msg):
    oks.append(msg)


def warn(msg):
    warns.append(msg)


# ---- package config ----
try:
    cfg = json.loads((ROOT / "pxt.json").read_text(encoding="utf-8"))
except Exception as e:
    cfg = {}
    fail(f"pxt.json: cannot parse ({e})")

for field in ("name", "description", "license", "version"):
    if not cfg.get(field):
        fail(f"pxt.json: missing or empty '{field}'")
    else:
        ok(f"pxt.json {field}: {cfg[field]}")

ver = str(cfg.get("version", ""))
if not re.fullmatch(r"\d+\.\d+\.\d+", ver):
    warn(f"pxt.json version '{ver}' is not semver x.y.z")

files = cfg.get("files", [])
testfiles = cfg.get("testFiles", [])

# ---- required files ----
readme = ROOT / "README.md"
if not readme.exists():
    fail("README.md missing")
else:
    if "README.md" not in files:
        warn("pxt.json files[] does not list README.md")
    size = readme.stat().st_size
    if size < 500:
        warn(f"README.md is only {size} bytes — reviewers expect real usage docs")
    else:
        ok(f"README.md ({size} bytes)")

if any((ROOT / n).exists() for n in ("LICENSE", "LICENSE.md", "LICENSE.txt")):
    ok("LICENSE file present")
else:
    fail("LICENSE file missing")

if (ROOT / "icon.png").exists():
    ok("icon.png present")
else:
    fail("icon.png missing (needed for the approved-extensions gallery)")

test_ts = ROOT / "test.ts"
if not testfiles:
    fail("pxt.json has no testFiles — a compiled test file is required")
elif "test.ts" not in testfiles:
    fail(f"testFiles {testfiles} does not include test.ts")
elif not test_ts.exists():
    fail("test.ts listed in testFiles but missing")
elif test_ts.stat().st_size < 100:
    warn(f"test.ts is only {test_ts.stat().st_size} bytes — add real test programs")
else:
    ok(f"test.ts in testFiles ({test_ts.stat().st_size} bytes)")

# ---- recommended ----
if not (ROOT / "CONTRIBUTING.md").exists():
    warn("no CONTRIBUTING.md")
else:
    ok("CONTRIBUTING.md present")

if not (ROOT / "_locales").is_dir():
    warn("no _locales/ — extension is English-only")
else:
    ok("_locales/ present")

try:
    tags = subprocess.run(["git", "tag"], cwd=ROOT, capture_output=True,
                          text=True, timeout=15).stdout.split()
    rel = [t for t in tags if re.fullmatch(r"v?\d+\.\d+\.\d+", t)]
    if rel:
        ok(f"{len(rel)} release tag(s), latest lexical: {sorted(rel)[-1]}")
    else:
        warn("no vX.Y.Z release tags — editors pin extensions by tag")
except Exception:
    warn("could not list git tags")

# ---- jsdoc coverage on exported API (help pages are generated from it) ----
main_ts = ROOT / "main.ts"
if main_ts.exists():
    src = main_ts.read_text(encoding="utf-8", errors="replace").splitlines()
    missing = 0
    for i, line in enumerate(src):
        if re.match(r"^\s*(export\s+)?(function|namespace)\s+\w+", line) and \
                "export function" in line:
            j = i - 1
            while j >= 0 and not src[j].strip():
                j -= 1
            if j < 0 or not src[j].strip().endswith("*/"):
                missing += 1
    if missing:
        warn(f"main.ts: {missing} exported function(s) without a jsdoc comment "
             f"(block help pages render empty)")
    else:
        ok("all exported main.ts functions have jsdoc")

print(f"extension-review: {len(oks)} ok, {len(warns)} warning(s), {len(fails)} failure(s)")
for m in fails:
    print(f"  FAIL  {m}")
for m in warns:
    print(f"  WARN  {m}")

sys.exit(1 if (fails and not "--warn-only" in sys.argv) else 0)
