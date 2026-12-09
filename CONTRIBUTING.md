# Contributing

This document is for developers of the extension. For usage documentation, see `README.md`.

## Development with Makefile

This repository includes a `Makefile` to wrap common PXT and release commands.

### Build and compile check

```bash
make build
```

This runs `pxt target microbit`, `pxt install`, and `pxt build`.

You can also use `make check` as an alias for `make build`.
`make test` runs `checkpkgcfg` + build + tutorial code check + the MakeCode extension-review checklist (`make extreview`).

### Tutorial code checks

Code fences in `tutorials/*.md` and `README.md` are labeled so a single
`pxt build` can compile every complete example:

- ` ```typescript ` — a **complete program** that compiles standalone
- ` ```typescript-fragment ` — a **partial snippet** referencing names
  declared elsewhere
- ` ```typescript-ignore ` — pseudocode or non-compilable illustration

```bash
make tutlabel   # auto-label fences after editing tutorials
make tutcode    # compile all full-program snippets; 0 errors required
```

Snippets referencing packages outside this repo's dependencies
(e.g. `robotpuVoice.`) are reported but skipped. All enums and constants in
this extension live inside the `robotPuCap` namespace — write
`robotPuCap.CapObject.Face`, not a bare `CapObject.Face`.

### Release a new version

```bash
make release VERSION=v0.1.0
```

This builds, bumps `version` in `pxt.json`, commits, pushes, and pushes the tag.
