#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CAPTURE_URL="${CAPTURE_URL:-}"
CAPTURE_DIR="${CAPTURE_DIR:-}"
RUNTIME_DIR="${RUNTIME_DIR:-/home/runner/work/_temp/omgithub-runtime}"

run() { /usr/bin/time -p "$@"; }

if [[ -z "$CAPTURE_URL" || -z "$CAPTURE_DIR" ]]; then
  echo 'Set CAPTURE_URL and CAPTURE_DIR.' >&2
  exit 1
fi
if [[ ! "$CAPTURE_URL" =~ ^https?:// ]]; then
  echo "CAPTURE_URL must be an absolute HTTP(S) URL: $CAPTURE_URL" >&2
  exit 1
fi
CAPTURE_DIR="$(run realpath -m "$CAPTURE_DIR")"
case "$CAPTURE_DIR/" in
  "$PROJECT_DIR/"*) echo 'CAPTURE_DIR must be outside the project source tree.' >&2; exit 1 ;;
esac

runtime="$HOME/.local/share/omgithub-playwright"
if [[ ! -r "$runtime/linux.json" || ! -r "$runtime/node_modules/playwright/package.json" || ! -r "$RUNTIME_DIR/scripts/default-capture.mjs" ]]; then
  echo 'Browser capture runtime is not installed or configured.' >&2
  exit 75
fi
run mkdir -p "$CAPTURE_DIR"

# The shared capture runner opens this exact URL in Chromium, waits for the game's rendered
# canvas, captures both viewport sizes, checks page/runtime errors, then closes its browser.
export CAPTURE_URL CAPTURE_DIR
export CAPTURE_READY_SELECTOR='canvas[data-rendered="true"]'
export CAPTURE_STRICT=1
export CAPTURE_AUTO_START=true
run node "$RUNTIME_DIR/scripts/default-capture.mjs"
