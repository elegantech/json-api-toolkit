#!/bin/sh
# Packs the publishable packages as tarballs into the given destination
# directory. Used to smoke-test the packages inside consumer projects
# (installed via `file:` + overrides) before any registry publishing exists.
#
# Usage (from the repo root, after `nub run build`):
#   nubx pnpm exec sh scripts/pack-into.sh /path/to/consumer/vendor/elegantech
set -eu

dest="$1"

mkdir -p "$dest"

for pkg in json-api-core json-api-nestjs-typeorm json-api-testing; do
  pnpm -C "packages/$pkg" pack --pack-destination "$dest"
done
