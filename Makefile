# The explorer uses internal packages of the Ritchie compiler. RITCHIE_ROOT is the
# root of a checkout of the compiler, and go.work directs the Go command to it.

ifeq ($(strip $(RITCHIE_ROOT)),)
$(error RITCHIE_ROOT is not set. Set it to the root of a checkout of the Ritchie compiler)
endif

GO       ?= go
LISTEN   ?= 127.0.0.1:7826

# The examples are in docs/examples of the public compiler repository. The development repository
# of the compiler keeps them in release/public.
PROGRAMS ?= $(RITCHIE_ROOT)$(shell test -d "$(RITCHIE_ROOT)/docs/examples" || echo /release/public)/docs/examples

VERSION  = ritchie.dev/explorer/internal/version
LDFLAGS  = -X $(VERSION).Explorer=$(shell release/version.sh .) -X $(VERSION).Compiler=$(shell release/version.sh "$(RITCHIE_ROOT)")

export RITCHIE_ROOT
export GOWORK := $(CURDIR)/go.work

.PHONY: build install test serve release go.work

build: go.work
	$(GO) build -ldflags "$(LDFLAGS)" -o bin/ ./cmd/rcatlas ./cmd/rcmodel

install: go.work
	$(GO) install -ldflags "$(LDFLAGS)" ./cmd/rcatlas ./cmd/rcmodel

test: go.work
	$(GO) vet ./...
	$(GO) test ./...

serve: build
	bin/rcatlas --listen="$(LISTEN)" "$(PROGRAMS)"

# Build the archives of every platform in dist/. RITCHIE_ROOT has to be at a release tag.
release: test
	rm -rf -- dist
	release/release.sh dist

go.work:
	@test -f "$$RITCHIE_ROOT/src/go.mod" || { echo "RITCHIE_ROOT holds no compiler source: $$RITCHIE_ROOT/src/go.mod does not exist" >&2; exit 1; }
	@rm -f go.work
	@$(GO) work init . "$$RITCHIE_ROOT/src"
