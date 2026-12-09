#!/usr/bin/env python3
"""
Compile-check every TypeScript/JavaScript code snippet in tutorials/*.md
(and README.md) against the extension's real API.

Model: every fence labeled a full program (```typescript / ```javascript /
```ts / ```blocks) is compiled standalone as

    namespace __s_N {
        <declarations hoisted from the snippet>
        function __run(): void { <snippet statements> }
    }

Fragments (```typescript-fragment, marked by
tools/label_tutorial_snippets.py) and ```typescript-ignore fences are
skipped.  All snippets are concatenated into test.ts for a single
`pxt build`, then diagnostics are mapped back to the markdown location.

Usage:
    python3 tools/check_tutorial_code.py [--files a.md b.md] [--keep] [--verbose]

Skip conventions:
  * ```...-fragment — fragment, not self-contained (auto-labeled)
  * ```...-ignore   — deliberately skipped (pseudocode, wrong-on-purpose)
  * snippets referencing external packages (billy.) are skipped & counted

Exit code: 0 if the generated program compiles without errors, else 1.
test.ts is always restored; use --dump PATH to inspect the generated file.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEST_TS = ROOT / "test.ts"
CHECK_LANGS = {"typescript", "javascript", "ts", "blocks"}
SKIP_NS = ("billy.",)  # external packages not in this repo's dependencies (extend with --skip-ns)

# Stubs for external packages used by tutorial snippets — snippets referencing
# these are still compiled (with the stub) instead of skipped. Keys are the
# namespace prefix as it appears in code.
EXTERNAL_STUBS = {
    # github:robotgyms/pxt-robotpu-voice
    "robotpuVoice.": """
enum VoicePreset { RobotPU = 0, Sam = 1, elf = 2, LittleRobot = 3 }
enum SingNote { C4 = 1, D4, E4, F4, G4, A4, B4, C5, D5, E5, F5, G5, A5, B5 }
namespace robotpuVoice {
    export function say(text: string): void {}
    export function sayPlayable(text: string): any { return 0 }
    export function sing(text: string): void {}
    export function singPhonemes(phonemes: string): void {}
    export function singPhonemesPlayable(phonemes: string): any { return 0 }
    export function singNote(note: SingNote, syllable: string, hold: number): void {}
    export function singNotePlayable(note: SingNote, syllable: string, duration: number): any { return 0 }
    export function singRest(hold: number): void {}
    export function singRestPlayable(duration: number): any { return 0 }
    export function rest(ms: number): void {}
    export function setVoice(preset: VoicePreset): void {}
    export function setVolume(volume: number): void {}
    export function setSingTempo(tempo: number): void {}
    export function stopSpeaking(): void {}
}
""",
}

# declaration openers (name captured where applicable)
DECL_RE = re.compile(
    r"^\s*(?:export\s+)?(?:declare\s+)?"
    r"(?:(let|const|var)\s+([A-Za-z_$][\w$]*)"
    r"|(function|class|enum|namespace|interface|abstract\s+class)\s+([A-Za-z_$][\w$]*)?"
    r"|(type)\s+([A-Za-z_$][\w$]*)|"
    r"(import)\b)"
)


def extract_snippets(md_path: Path):
    """Yield (line_no, lang, code) for fenced code blocks."""
    lines = md_path.read_text(encoding="utf-8").splitlines(keepends=True)
    in_fence = False
    lang = ""
    start = 0
    buf = []
    for i, line in enumerate(lines, 1):
        stripped = line.rstrip("\n")
        if not in_fence:
            m = re.match(r"^```(\S*)\s*$", stripped)
            if m:
                lang, start, buf = m.group(1).lower(), i, []
                in_fence = True
        elif stripped == "```":
            in_fence = False
            if lang in CHECK_LANGS:
                yield start + 1, lang, "".join(buf)
        else:
            buf.append(line)


def _brace_delta(line: str) -> int:
    """Net {} change in a line, ignoring comments and strings."""
    line = re.sub(r"//.*", "", line)
    line = re.sub(r'"(?:[^"\\]|\\.)*"', '""', line)
    line = re.sub(r"'(?:[^'\\]|\\.)*'", "''", line)
    line = re.sub(r"`[^`]*`", "``", line)
    return line.count("{") - line.count("}")


def split_declarations(code: str):
    """Split snippet into [(name, text)] top-level declarations + statement lines.

    A decl is top-level when it starts at brace-depth 0 — tutorials don't
    indent consistently, so column indentation is unreliable. Decls inside
    callbacks/blocks stay in the run body so closure params (msg, name,
    value, ...) remain in scope.
    """
    decls = []
    stmts = []
    seen_text = set()
    lines = code.splitlines()
    i = 0
    n = len(lines)
    depth = 0  # brace depth at the start of the current line
    while i < n:
        m = DECL_RE.match(lines[i]) if depth == 0 else None
        if not m:
            stmts.append(lines[i])
            depth += _brace_delta(lines[i])
            i += 1
            continue
        kind = m.group(1) or m.group(3) or m.group(5) or m.group(6)
        name = m.group(2) or m.group(4) or m.group(6)  # may be None (import)
        block = [lines[i]]
        i += 1
        if kind in ("let", "const", "var"):
            # consume while brackets are unbalanced or the decl list continues
            bd = sum(c in "{[(" for c in block[0]) - sum(c in "}])" for c in block[0])
            while i < n and (bd > 0 or block[-1].rstrip().endswith(",")):
                block.append(lines[i])
                bd += sum(c in "{[(" for c in lines[i]) - sum(c in "}])" for c in lines[i])
                i += 1
        elif kind in ("type", "import"):
            pass  # single line
        else:
            bd = _brace_delta(block[0])
            while bd > 0 and i < n:
                block.append(lines[i])
                bd += _brace_delta(lines[i])
                i += 1
        text = "\n".join(block)
        if text not in seen_text:  # dedupe identical repeated decls
            seen_text.add(text)
            decls.append((name, text))
        depth = 0  # decl block consumed its own braces
    return decls, stmts


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--files", nargs="*", help="only these tutorial files")
    ap.add_argument("--skip-ns", nargs="*", default=[],
                    help="extra namespace prefixes (e.g. robotPuPro.) marking external-package snippets to skip")
    ap.add_argument("--dump", metavar="PATH", help="write the generated test.ts to PATH for debugging")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    md_files = [ROOT / f for f in args.files] if args.files else \
        sorted((ROOT / "tutorials").glob("*.md")) + [ROOT / "README.md"]

    out = ["// AUTO-GENERATED by tools/check_tutorial_code.py — do not edit\n"]
    cur = 1
    spans = []          # (start, end, file, mdline) covering each __run body
    skipped_ext = 0
    total = 0
    sidx = 0
    needed_stubs = set()
    bodies = []         # (rel, mdline, code) kept so stubs can be emitted first
    for f in md_files:
        for mdline, lang, code in extract_snippets(f):
            if any(ns in code for ns in SKIP_NS + tuple(args.skip_ns)):
                skipped_ext += 1
                continue
            total += 1
            bodies.append((str(f.relative_to(ROOT)), mdline, code))
            for ns in EXTERNAL_STUBS:
                if ns in code:
                    needed_stubs.add(ns)

    for ns in needed_stubs:
        stub = EXTERNAL_STUBS[ns]
        out.append(f"// STUB for external package {ns}\n"); cur += 1
        out.append(stub.lstrip("\n"))
        cur += stub.count("\n")
        if not stub.endswith("\n"):
            out.append("\n"); cur += 1

    for rel, mdline, code in bodies:
        decls, stmts = split_declarations(code)
        out.append(f'// SNIPPET {rel}:{mdline}\n'); cur += 1
        out.append(f"namespace __s_{sidx} {{\n"); cur += 1
        for name, text in decls:
            out.append(text + "\n"); cur += text.count("\n") + 1
        out.append("function __run(): void {\n"); cur += 1
        start = cur
        out.extend(s + "\n" for s in stmts); cur += len(stmts)
        out.append("}\n}\n"); cur += 2
        spans.append((start, start + len(stmts) - 1, rel, mdline))
        sidx += 1

    print(f"check-tutorial-code: {total} full-program snippets from {len(md_files)} files "
          f"({len(needed_stubs)} stubbed, {skipped_ext} skipped: external package)")

    generated = "".join(out)
    original = TEST_TS.read_text(encoding="utf-8")
    proc = None
    output = ""
    try:
        TEST_TS.write_text(generated, encoding="utf-8")
        proc = subprocess.run(["pxt", "build"], cwd=ROOT, capture_output=True, text=True)
        output = proc.stdout + proc.stderr
    finally:
        TEST_TS.write_text(original, encoding="utf-8")
        if args.dump:
            Path(args.dump).write_text(generated, encoding="utf-8")
    if proc is None:
        print("failed to run `pxt build`")
        return 1
    if args.verbose:
        print(output)

    errors = warnings = 0
    for m in re.finditer(r"test\.ts\((\d+),(\d+)\):\s*(error|warning)\s*(TS\d+)?:?\s*(.*)", output):
        ln, sev, code_, msg = int(m.group(1)), m.group(3), m.group(4) or "", m.group(5).strip()
        owner = next(((f_, ml, ln - s) for s, e, f_, ml in spans if s <= ln <= e), None)
        if owner:
            f_, ml, off = owner
            print(f"  {sev}: {f_} (snippet at md line {ml}, +{off}) {code_} {msg}")
        else:
            print(f"  {sev}: generated decl @line {ln} {code_} {msg}")
        if sev == "error":
            errors += 1
        else:
            warnings += 1

    print(f"\n{errors} error(s), {warnings} warning(s)")
    if proc.returncode != 0 and errors == 0:
        print("pxt build failed without snippet diagnostics:")
        print(output[-3000:])
        return 1
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
