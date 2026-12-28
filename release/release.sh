#!/bin/sh
# Build the release archives of the explorer into a new directory. Run it with make release.
#
#   release/release.sh DIR
#
# RITCHIE_ROOT is a checkout of a compiler release, and GOWORK names the workspace that holds it.
# The script publishes nothing.
set -eu

out=$1
targets='darwin/amd64 darwin/arm64 linux/amd64 linux/arm64 windows/amd64 windows/arm64'
commands='./cmd/rcatlas ./cmd/rcmodel'
embed='embed.css modules.css index.js modules.js embed.js'
export CGO_ENABLED=0

fail() {
  printf '%s\n' "release: $*" >&2
  exit 1
}

# A version names a commit, so both checkouts have to equal their commits. The tag of the compiler
# lets a reader of the version find its source.
[ ! -e "$out" ] || fail "$out already exists"
[ -z "$(git status --porcelain)" ] || fail "the working tree has uncommitted changes"
[ -z "$(git -C "$RITCHIE_ROOT" status --porcelain)" ] || fail "$RITCHIE_ROOT has uncommitted changes"
git -C "$RITCHIE_ROOT" describe --tags --exact-match --match '[0-9]*' >/dev/null 2>&1 ||
  fail "$RITCHIE_ROOT is not at a release tag of the compiler"
explorer=$(release/version.sh .)
compiler=$(release/version.sh "$RITCHIE_ROOT")

mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

# Compile the targets at the same time.
flags="-s -w -X ritchie.dev/explorer/internal/version.Explorer=$explorer -X ritchie.dev/explorer/internal/version.Compiler=$compiler"
for target in $targets; do
  bin=$work/$(echo "$target" | tr / -)/bin
  mkdir -p "$bin"
  (GOOS=${target%/*} GOARCH=${target#*/} go build -trimpath -ldflags "$flags" -o "$bin/" $commands ||
    echo "$target" >>"$work/failed") &
done
wait
[ ! -e "$work/failed" ] || fail "the build failed for $(tr '\n' ' ' <"$work/failed")"

# Collect the license files of each module and of each package with its own license that a command
# links on any target.
notices=$work/third-party
for target in $targets; do
  GOOS=${target%/*} GOARCH=${target#*/} go list -deps \
    -f '{{with .Module}}{{if .Version}}{{.Path}}|{{.Dir}}|{{$.Dir}}{{end}}{{end}}' $commands
done | sort -u >"$work/linked"
[ -s "$work/linked" ] || fail "the list of the linked modules is empty"
while IFS='|' read -r module root package; do
  for dir in "$root" "$package"; do
    for file in "$dir"/LICENSE* "$dir"/LICENCE* "$dir"/COPYING* "$dir"/NOTICE* "$dir"/PATENTS*; do
      [ -f "$file" ] || continue
      to=$notices/$module${dir#"$root"}
      mkdir -p "$to"
      cp -f "$file" "$to/"
      chmod 644 "$to/$(basename "$file")"
    done
  done
  ls "$notices/$module"/* >/dev/null 2>&1 || fail "$module has no license file"
done <"$work/linked"

# The commands link the standard library of Go. Some packages of Go keep its license one directory
# above GOROOT.
goroot=$(go env GOROOT)
for file in "$goroot/LICENSE" "$goroot/../LICENSE"; do
  if [ -f "$file" ] && grep -q 'The Go Authors' "$file"; then
    mkdir -p "$notices/go"
    cp "$file" "$notices/go/LICENSE"
    break
  fi
done
[ -f "$notices/go/LICENSE" ] || fail "the license of Go is not in $goroot"

for target in $targets; do
  name=ritchie-explorer-$explorer-$(echo "$target" | tr / -)
  tree=$work/trees/$name
  mkdir -p "$tree/embed"
  mv "$work/$(echo "$target" | tr / -)/bin" "$tree/bin"
  cp LICENSE THIRD-PARTY-NOTICES "$tree/"
  cp release/README.md "$tree/README.md"
  cp -R "$notices" "$tree/third-party"
  for file in $embed; do cp "cmd/rcatlas/web/$file" "$tree/embed/"; done
done

go run ./release/pack "$work/trees" "$out" "$(git log -1 --format=%ct)" "ritchie-explorer-$explorer-SHA256SUMS"
printf '%s\n' "built $explorer with the compiler $compiler in $out"
