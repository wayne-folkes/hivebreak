#!/usr/bin/env bash
# Regenerates the cel-shaded ship icons, client/public/ships/cel/<ship>.png, from the game's models
# (design/ship-icons.html). Run it after changing a ship's model or the cel materials.
# Needs Google Chrome in /Applications. Override with CHROME=/path/to/chrome.
set -euo pipefail

cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PORT=5198
OUT="$PWD/public/ships/cel"
mkdir -p "$OUT"
TMP="$(mktemp -d)"

node_modules/.bin/vite --port "$PORT" --strictPort >/dev/null &
SERVER=$!
trap 'kill "$SERVER"; rm -rf "$TMP"' EXIT
until curl -sf "http://localhost:$PORT/design/ship-icons.html" >/dev/null; do
  kill -0 "$SERVER"
  sleep 0.2
done

for ship in breaker interceptor lancer bastion arc siege; do
  "$CHROME" --headless=new --no-sandbox --enable-unsafe-swiftshader --virtual-time-budget=10000 --no-first-run \
    --user-data-dir="$TMP/profile" --dump-dom "http://localhost:$PORT/design/ship-icons.html?ship=$ship" 2>/dev/null |
    sed -n 's/.*data:image\/png;base64,\([^"]*\)".*/\1/p' | base64 -d > "$TMP/$ship.png"
  [[ -s "$TMP/$ship.png" ]] || { echo "Chrome did not draw $ship" >&2; exit 1; }
  mv "$TMP/$ship.png" "$OUT/$ship.png"
  echo "wrote $OUT/$ship.png"
done
