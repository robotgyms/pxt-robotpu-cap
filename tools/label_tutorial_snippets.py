#!/usr/bin/env python3
"""
Label every code fence in tutorials/*.md (and README.md) as a full
program or a fragment:

  ```typescript          ->  ```typescript          (self-contained program)
  ```typescript          ->  ```typescript-fragment (references names it
                                                     does not declare)

Detection: collect every identifier the snippet *uses*, subtract the
identifiers it *declares* and the globals exported by the extension and
its dependencies (pxt_modules/).  Any leftover name -> fragment.

  * fences already tagged -ignore are left untouched
  * fences already tagged -fragment are re-analyzed (idempotent)
  * non-checked languages (text, mermaid, bash, ...) are untouched

Usage:
    python3 tools/label_tutorial_snippets.py [--files a.md b.md] [--dry-run]
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    from check_tutorial_code import EXTERNAL_STUBS
except ImportError:
    EXTERNAL_STUBS = {}
CHECK_LANGS = {"typescript", "javascript", "ts", "blocks"}

TS_KEYWORDS = set("""
if else for while do switch case default break continue return function
let const var class enum interface type namespace import export from as
extends implements public private protected static readonly abstract
async await void this super new typeof instanceof in of delete yield try
catch finally throw true false null undefined get set constructor is
infer keyof never object string number boolean any unknown declare
""".split())
JS_BUILTINS = set("""
Math JSON Object Array String Number Boolean Promise Symbol RegExp Date
Map Set Error parseInt parseFloat isNaN isFinite NaN Infinity undefined
console setTimeout setInterval clearTimeout clearInterval encodeURIComponent
decodeURIComponent eval globalThis
""".split())


def collect_globals():
    """Top-level declared names across deps (pxt_modules) + this package."""
    names = set()
    srcs = list((ROOT / "pxt_modules").rglob("*.ts")) + list(ROOT.glob("*.ts"))
    decl = re.compile(
        r"^(?:export\s+)?(?:declare\s+)?"
        r"(?:const\s+enum|namespace|enum|class|interface|const|let|var|function|type)\s+([A-Za-z_$][\w$]*)")
    for p in srcs:
        if not p.exists():
            continue
        try:
            txt = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        depth = 0
        for line in txt.splitlines():
            s = line.strip()
            m = decl.match(s)
            if m and depth == 0:
                names.add(m.group(1))
            depth += line.count("{") - line.count("}")
    # micro:bit globals that live in target-side declares
    names.update("""basic input music radio pins serial control led game
        images loops bluetooth devices robotPuPro pupro pxsim Math
        randint Buffer msgpack console""".split())
    # names provided by EXTERNAL_STUBS (external packages the checker stubs
    # for) — snippets using them are full programs compiled against the stub
    stub_decl = re.compile(
        r"^(?:enum|namespace|interface|class|type|const|let|var|function)\s+([A-Za-z_$][\w$]*)")
    for stub in EXTERNAL_STUBS.values():
        for line in stub.splitlines():
            m = stub_decl.match(line)
            if m:
                names.add(m.group(1))
    return names


def collect_ns_members():
    """Map of exported member name -> namespace (e.g. Action -> robotPuPro).

    Used to flag fragments whose 'missing' names are really unqualified
    uses of namespaced API — a compile error, not a tutorial fragment.
    """
    members = {}
    srcs = list((ROOT / "pxt_modules").rglob("*.ts")) + list(ROOT.glob("*.ts"))
    ns_re = re.compile(r"^namespace\s+([A-Za-z_$][\w$]*)")
    member_re = re.compile(
        r"^\s*export\s+(?:const\s+enum|enum|class|interface|const|let|var|function|type)\s+([A-Za-z_$][\w$]*)")
    for p in srcs:
        if not p.exists():
            continue
        try:
            txt = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        ns = None
        depth = 0
        for line in txt.splitlines():
            m = ns_re.match(line.strip()) if depth == 0 else None
            if m:
                ns = m.group(1)
            if ns:
                mm = member_re.match(line)
                if mm:
                    members.setdefault(mm.group(1), ns)
            depth += line.count("{") - line.count("}")
            if depth <= 0:
                ns = None
                depth = 0
    return members


DECL_NAME = re.compile(
    r"\b(?:let|const|var|function\*?|class|enum|interface|type|namespace)"
    r"\s*[*]?\s*([A-Za-z_$][\w$]*)")
FUNC_PARAMS = re.compile(r"\bfunction\s*[A-Za-z_$\w$]*\s*\(([^)]*)\)")
ARROW_PARAMS = re.compile(r"(?:\(|^|,)\s*([A-Za-z_$][\w$]*(?:\s*,\s*[A-Za-z_$][\w$]*)*)\s*\)\s*=>|\b([A-Za-z_$][\w$]*)\s*=>")
FOR_DECL = re.compile(r"\bfor\s*\(\s*(?:let|const|var)\s+([A-Za-z_$][\w$]*)")
CATCH_DECL = re.compile(r"\bcatch\s*\(\s*([A-Za-z_$][\w$]*)")
DESTRUCT = re.compile(r"\b(?:let|const|var)\s*([{[][^}\]]*[}\]])")
IDENT = re.compile(r"[A-Za-z_$][\w$]*")


def strip_comments_and_strings(code: str) -> str:
    code = re.sub(r"/\*.*?\*/", " ", code, flags=re.S)
    code = re.sub(r"//[^\n]*", " ", code)
    # template literals: keep ${...} contents as real expressions
    code = re.sub(r"`([^`]*)`",
                  lambda m: '"" ' + " ".join("(" + e + ")" for e in re.findall(r"\$\{([^}]*)\}", m.group(1))),
                  code)
    code = re.sub(r'"(?:[^"\\]|\\.)*"', '""', code)
    code = re.sub(r"'(?:[^'\\]|\\.)*'", '""', code)
    return code


def names_used_at_top_level(code: str):
    """Identifiers used outside any {} block — these can't resolve to
    callback/function params or loop-scoped vars."""
    code = strip_comments_and_strings(code)
    # blank parameter lists: their names are declarations, not uses
    code = re.sub(r"\bfunction\s*[A-Za-z_$\w$]*\s*\([^)]*\)", "function()", code)
    code = re.sub(r"\bcatch\s*\([^)]*\)", "catch()", code)
    code = re.sub(r"\([^)]*\)\s*=>", "() =>", code)
    code = re.sub(r"\b[A-Za-z_$][\w$]*\s*=>", "() =>", code)
    names = set()
    depth = 0
    for m in IDENT.finditer(code):
        seg_start = m.start()
        depth += code[:seg_start].count("{") - code[:seg_start].count("}")
        depth = max(0, depth)
        j = seg_start - 1
        if depth == 0 and not (j >= 0 and code[j] == "."):
            names.add(m.group(0))
    return names


def declared_names(code: str):
    names = set(m.group(1) for m in DECL_NAME.finditer(code))
    for m in FUNC_PARAMS.finditer(code):
        for p in m.group(1).split(","):
            p = p.split("=")[0].split(":")[0].strip().lstrip(".")
            if re.fullmatch(r"[A-Za-z_$][\w$]*", p):
                names.add(p)
    for m in ARROW_PARAMS.finditer(code):
        for grp in m.groups():
            if grp:
                for p in grp.split(","):
                    p = p.split("=")[0].split(":")[0].strip()
                    if re.fullmatch(r"[A-Za-z_$][\w$]*", p):
                        names.add(p)
    for m in FOR_DECL.finditer(code):
        names.add(m.group(1))
    for m in CATCH_DECL.finditer(code):
        names.add(m.group(1))
    for m in DESTRUCT.finditer(code):
        inner = m.group(1)[1:-1]
        for p in inner.split(","):
            p = p.split(":")[-1].split("=")[0].strip()
            if re.fullmatch(r"[A-Za-z_$][\w$]*", p):
                names.add(p)
    # enum member names are scoped decls, not uses
    for m in re.finditer(r"\benum\s+[A-Za-z_$][\w$]*\s*\{([^}]*)\}", code):
        for p in m.group(1).split(","):
            p = p.split("=")[0].strip()
            if re.fullmatch(r"[A-Za-z_$][\w$]*", p):
                names.add(p)
    return names


def used_names(code: str):
    code = strip_comments_and_strings(code)
    names = set()
    for m in IDENT.finditer(code):
        t = m.group(0)
        if t in TS_KEYWORDS or t in JS_BUILTINS:
            continue
        # property access: identifier preceded by a dot
        j = m.start() - 1
        if j >= 0 and code[j] == ".":
            continue
        names.add(t)
    return names


def label_file(path: Path, globals_: set, ns_members: dict, dry_run=False):
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    out = []
    i = 0
    stats = {"full": 0, "fragment": 0, "ignored": 0, "changed": 0, "typos": 0}
    while i < len(lines):
        line = lines[i]
        m = re.match(r"^(```)(typescript|javascript|ts|blocks)(-\w+)?\s*$", line.rstrip())
        if not m:
            out.append(line)
            i += 1
            continue
        fence, lang, suffix = m.group(1), m.group(2), m.group(3) or ""
        # find matching close fence
        j = i + 1
        body = []
        while j < len(lines) and lines[j].rstrip() != "```":
            body.append(lines[j])
            j += 1
        if j >= len(lines):  # unterminated — bail, copy verbatim
            out.append(line)
            i += 1
            continue
        code = "".join(body)
        if "ignore" in suffix:
            stats["ignored"] += 1
            out.append(line)
            i = j + 1
            out.extend(body)
            out.append(lines[j])
            continue
        decls = declared_names(code)
        missing = used_names(code) - decls - globals_
        # function/callback/catch params only scope inside their body —
        # if such a name is also used at top level it is really missing
        param_scoped = set()
        for m in FUNC_PARAMS.finditer(code):
            for p in m.group(1).split(","):
                p = p.split("=")[0].split(":")[0].strip().lstrip(".")
                if re.fullmatch(r"[A-Za-z_$][\w$]*", p):
                    param_scoped.add(p)
        for m in ARROW_PARAMS.finditer(code):
            for grp in m.groups():
                if grp:
                    for p in grp.split(","):
                        p = p.split("=")[0].split(":")[0].strip()
                        if re.fullmatch(r"[A-Za-z_$][\w$]*", p):
                            param_scoped.add(p)
        for m in CATCH_DECL.finditer(code):
            param_scoped.add(m.group(1))
        missing |= names_used_at_top_level(code) & param_scoped
        # `this` at top level means the snippet is a method/internal
        # fragment (e.g. copied from robotpu.ts) — can't stand alone
        uses_this = bool(re.search(r"\bthis\s*\.", code)) and not re.search(r"\bclass\s+\w+", code)
        is_frag = bool(missing) or uses_this
        new_suffix = "-fragment" if is_frag else ""
        stats["fragment" if is_frag else "full"] += 1
        if missing:
            typos = sorted(n for n in missing if n in ns_members)
            extra = (f" — TYPO? needs qualifier: "
                     + ", ".join(f"{n} -> {ns_members[n]}.{n}" for n in typos)) if typos else ""
            print(f"  {path.relative_to(ROOT)}:{i + 1} fragment — missing: "
                  f"{', '.join(sorted(missing))}{extra}")
            if typos:
                stats["typos"] += len(typos)
        new_line = f"{fence}{lang}{new_suffix}\n"
        if new_line != line:
            stats["changed"] += 1
        out.append(new_line)
        out.extend(body)
        out.append(lines[j])
        i = j + 1
    rel = path.relative_to(ROOT)
    if stats["changed"] and not dry_run:
        path.write_text("".join(out), encoding="utf-8")
    if stats["full"] or stats["fragment"]:
        print(f"{rel}: {stats['full']} full, {stats['fragment']} fragment, "
              f"{stats['ignored']} ignored, {stats['changed']} fence(s) {'would change' if dry_run else 'updated'}")
    return stats


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--files", nargs="*")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    globals_ = collect_globals()
    ns_members = collect_ns_members()
    md_files = [ROOT / f for f in args.files] if args.files else \
        sorted((ROOT / "tutorials").glob("*.md")) + [ROOT / "README.md"]
    tot = {"full": 0, "fragment": 0, "ignored": 0, "changed": 0, "typos": 0}
    for f in md_files:
        s = label_file(f, globals_, ns_members, args.dry_run)
        for k in tot:
            tot[k] += s[k]
    print(f"\nTotal: {tot['full']} full programs, {tot['fragment']} fragments, "
          f"{tot['ignored']} ignored, {tot['changed']} fences "
          f"{'would change' if args.dry_run else 'updated'}"
          f"{', ' + str(tot['typos']) + ' likely-unqualified-API typo(s)' if tot['typos'] else ''}")
    return 1 if tot["typos"] else 0


if __name__ == "__main__":
    sys.exit(main())
