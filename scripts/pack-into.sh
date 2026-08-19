#!/bin/sh
# Packs the publishable packages as tarballs into the given destination
# directory. Used to smoke-test the packages inside consumer projects
# (installed via `file:` + overrides) before any registry publishing exists.
#
# Usage (from the repo root, after `nub run build`):
#   sh scripts/pack-into.sh /path/to/consumer/vendor/elegantech
set -eu

dest="$1"

mkdir -p "$dest"

# Resolved before the per-package `cd`, so a relative destination still means
# what the caller typed.
dest=$(cd "$dest" && pwd)

for pkg in json-api-core json-api-nestjs-typeorm json-api-testing; do
  # `nub pack` packs the current directory: no `-C` equivalent, hence the subshell.
  (cd "packages/$pkg" && nub pack --pack-destination "$dest")
done
