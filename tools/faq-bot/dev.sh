#!/bin/bash
# Runs the site locally with the MARS FAQ assistant answering from a fake API (no key, no cost).
# Usage: bash tools/faq-bot/dev.sh     then open http://localhost:8787/mars-ask
# Test passwords are in .dev.vars (mentor-pass-1, fellow-pass-1). Stop with Ctrl-C.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f .dev.vars ] || { echo "ERROR: .dev.vars is missing. See README.md, MARS FAQ assistant." >&2; exit 1; }
node tools/faq-bot/stub.mjs &
STUB=$!
trap 'kill $STUB 2>/dev/null' EXIT
npx wrangler dev --port 8787
