#!/bin/sh
# Print the version of a Git checkout: the release tag of its commit, or else the date and the
# hash of the commit, which is the form of the release tags. Only tags that start with a
# digit count, because a checkout can also have tags that do not name a version.
#
#   release/version.sh DIR
set -eu

cd "$1"
version=$(git describe --tags --exact-match --match '[0-9]*' 2>/dev/null ||
  git log -1 --format=%cd-%h --date=short --abbrev=8 2>/dev/null) || {
  echo unknown
  exit 0
}
[ -z "$(git status --porcelain)" ] || version=$version-modified
printf '%s\n' "$version"
