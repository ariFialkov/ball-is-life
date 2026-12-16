#!/usr/bin/env bash
# Records every missing commentary clip in short runs (see generate.py), two shards side by side,
# then packs public/commentary. Usage: tools/commentary/record.sh [python]   (from the repo root)
set -u
PY="${1:-${COMMENTARY_PYTHON:-python3}}"
SPEC=tools/commentary/.cache/clips.json
mkdir -p tools/commentary/.cache
node --experimental-strip-types tools/commentary/export.ts > "$SPEC" || exit 1
shard() {
  while true; do
    "$PY" tools/commentary/generate.py "$SPEC" --no-pack --shard "$1/2" --limit 120 2>&1 | grep --line-buffered -E "^\[|Traceback|Error|no take"
    rc=${PIPESTATUS[0]}
    [ "$rc" -eq 3 ] || return "$rc"
  done
}
shard 0 & a=$!
shard 1 & b=$!
wait $a; ra=$?
wait $b; rb=$?
[ "$ra" -eq 0 ] && [ "$rb" -eq 0 ] || { echo "recording stopped (shards: $ra, $rb); run again to continue" >&2; exit 1; }
"$PY" tools/commentary/generate.py "$SPEC" --pack-only
