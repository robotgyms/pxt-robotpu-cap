.PHONY: target install build check test release tag push-tag clean tutlabel tutcode extreview checkpkgcfg help

PXT ?= pxt
# extra args for pxt build, e.g. make test PXTARGS=--cloud (C++ packages)
PXTARGS ?=
PUPPETEER_SKIP_DOWNLOAD ?= 1
export PUPPETEER_SKIP_DOWNLOAD

target:
	$(PXT) target microbit

install: target
	$(PXT) install

build: install
	$(PXT) build $(PXTARGS)

check: build

checkpkgcfg:
	$(PXT) checkpkgcfg

# Label tutorial code fences: ```typescript (full program) vs
# ```typescript-fragment (references names it doesn't declare).
tutlabel:
	python3 tools/label_tutorial_snippets.py

# Compile all full-program tutorial snippets in one pxt build.
# External-package snippets are stubbed (robotpuVoice) or skipped
# (billy.; extend with --skip-ns).
tutcode:
	python3 tools/check_tutorial_code.py $(PXTARGS)

# MakeCode extension-approval checklist (required files, package config,
# jsdoc coverage). Warns don't fail; missing files/config do.
extreview:
	python3 tools/check_extension.py

test: install checkpkgcfg tutlabel build tutcode extreview

release: test
	@test -n "$(VERSION)" || (echo "Usage: make release VERSION=v*.*.**" && exit 1)
	python3 -c 'import json; p="pxt.json"; v="$(VERSION)"; v=v[1:] if v.startswith("v") else v; data=json.load(open(p)); data["version"]=v; open(p,"w").write(json.dumps(data, indent=4) + "\n")'
	git add pxt.json main.ts test.ts Makefile _locales/ tutorials/
	git diff --cached --quiet --exit-code || git commit -m "Release $(VERSION)"
	git push
	$(MAKE) push-tag VERSION=$(VERSION)

tag:
	@test -n "$(VERSION)" || (echo "Usage: make tag VERSION=*.*.**" && exit 1)
	git rev-parse "$(VERSION)" >/dev/null 2>&1 || git tag "$(VERSION)"

push-tag: tag
	git push origin "$(VERSION)"

clean:
	rm -rf built

help:
	@echo "Available targets:"
	@echo "  make target - install/init the MakeCode micro:bit target"
	@echo "  make install - install MakeCode package dependencies"
	@echo "  make build  - init target, install dependencies, and compile the MakeCode extension"
	@echo "  make check  - alias for build"
	@echo "  make test   - build + tutorial code check"
	@echo "  make tutcode - compile all full-program tutorial snippets"
	@echo "  make tutlabel - auto-label tutorial code fences"
	@echo "  make release VERSION=v0.0.1 - run full test suite, then update pxt.json, commit, push, tag"
	@echo "  make tag VERSION=v0.0.1 - create a local release tag"
	@echo "  make push-tag VERSION=v0.0.1 - create and push a release tag"
	@echo "  make clean  - remove local PXT build output"
