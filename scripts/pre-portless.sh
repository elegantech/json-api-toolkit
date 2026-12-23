#!/usr/bin/env sh
# Start the local proxy in the right mode before `turbo run dev`. Invoked by the
# root `dev` / `dev:lan` scripts (`nub run pre-portless && turbo run dev`), so it
# only runs on `nub run dev` / `nub run dev:lan` from the repo root. Requires a
# POSIX shell (sh/bash/zsh). It writes no files.
set -e

# Any app name registered by this repo; used only to probe the running proxy's
# current port/TLD. Update when the first real app lands.
PROBE_APP="json-api"

# Full bypass (PORTLESS=0): skip the proxy; apps fall back to their default ports.
if [ "${PORTLESS:-}" = "0" ]; then
  exit 0
fi

# `portless` is a pinned devDependency; `nub run` puts the workspace node_modules/.bin on PATH.
if ! command -v portless > /dev/null 2>&1; then
  echo "x portless is not available. Run: nub install" >&2
  exit 1
fi

# The proxy is one process per machine, shared by every project that uses Portless,
# each with its own version. One that is older than a client can stop noticing new
# routes, which answer 404 until it restarts. So a proxy older than the Portless of
# this run is restarted, and a newer one is left alone.
#
# Portless does not report the version of the proxy: it is read from the package of
# the script its process runs. That path is a symlink when the CLI is global, so a
# global CLI updated while its proxy runs goes unnoticed (`portless proxy stop`).
proxy_version() {
  pid=$(cat "${PORTLESS_STATE_DIR:-$HOME/.portless}/proxy.pid" 2> /dev/null) || return 0
  [ -n "$pid" ] || return 0
  # `<node> <script> proxy start <flags>`: both paths are absolute and may have spaces.
  command_line=$(ps -ww -o args= -p "$pid" 2> /dev/null) || return 0
  case "$command_line" in
    /*" /"*" proxy start"*) ;;
    *) return 0 ;;
  esac
  script=${command_line%% proxy start*}
  SCRIPT="/${script#* /}" node -p '
    const cli = require("node:fs").realpathSync(process.env.SCRIPT);
    const manifest = require(require("node:path").resolve(cli, "../../package.json"));
    manifest.name === "portless" ? manifest.version : "";
  ' 2> /dev/null || true
}

PORTLESS_VERSION=$(portless --version 2> /dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n1)
RUNNING_VERSION=$(proxy_version)
if [ -n "$RUNNING_VERSION" ] && [ "$RUNNING_VERSION" != "$PORTLESS_VERSION" ] \
  && [ "$(printf '%s\n%s\n' "$RUNNING_VERSION" "$PORTLESS_VERSION" | sort -V | head -n1)" = "$RUNNING_VERSION" ]; then
  echo "portless proxy $RUNNING_VERSION is older than portless $PORTLESS_VERSION: restarting it." >&2
  portless proxy stop > /dev/null 2>&1 || true
fi

# Desired config. Port: 1355 by default (no sudo, any OS). LAN: set PORTLESS_LAN=1
# (e.g. via `pnpm dev:lan`) to serve *.local over mDNS for other devices.
WANT_PORT="${PORTLESS_PORT:-1355}"
WANT_LAN=no
[ "${PORTLESS_LAN:-}" = "1" ] && WANT_LAN=yes

# Current config of the running proxy. `portless get` reports the live proxy's port
# and TLD (it ignores env vars), so we can tell whether a restart is needed.
URL=$(portless get "$PROBE_APP" 2> /dev/null || true)
CUR_PORT=$(printf '%s' "$URL" | grep -oE ':[0-9]{2,5}' | tr -d ':' | head -n1)
[ -z "$CUR_PORT" ] && CUR_PORT=443
case "$URL" in
  *.local | *.local:*) CUR_LAN=yes ;;
  *) CUR_LAN=no ;;
esac

# If the running proxy is on a different port or LAN mode than we want, stop it so
# the next start brings it up with the right settings.
if [ "$CUR_PORT" != "$WANT_PORT" ] || [ "$CUR_LAN" != "$WANT_LAN" ]; then
  portless proxy stop > /dev/null 2>&1 || true
fi

# Start with the desired config (idempotent: a no-op if already running this way).
if [ "$WANT_LAN" = yes ]; then
  portless proxy start -p "$WANT_PORT" --lan
else
  portless proxy start -p "$WANT_PORT"
fi
