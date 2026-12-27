# The explorer uses internal packages of the Ritchie compiler. RITCHIE_ROOT is the
# root of a checkout of the compiler, and go.work directs the Go command to it.

ifeq ($(strip $(RITCHIE_ROOT)),)
$(error RITCHIE_ROOT is not set. Set it to the root of a checkout of the Ritchie compiler)
endif

GO       ?= go
LISTEN   ?= 127.0.0.1:7826
PROGRAMS ?= $(RITCHIE_ROOT)/release/public/docs/examples

export RITCHIE_ROOT
export GOWORK := $(CURDIR)/go.work

.PHONY: build install test serve go.work

build: go.work
	$(GO) build -o bin/ ./cmd/rcatlas ./cmd/rcmodel

install: go.work
	$(GO) install ./cmd/rcatlas ./cmd/rcmodel

test: go.work
	$(GO) vet ./...
	$(GO) test ./...

serve: build
	bin/rcatlas --listen="$(LISTEN)" "$(PROGRAMS)"

go.work:
	@test -f "$$RITCHIE_ROOT/src/go.mod" || { echo "RITCHIE_ROOT holds no compiler source: $$RITCHIE_ROOT/src/go.mod does not exist" >&2; exit 1; }
	@rm -f go.work
	@$(GO) work init . "$$RITCHIE_ROOT/src"
