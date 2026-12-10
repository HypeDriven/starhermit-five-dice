#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
runtime=${STARHERMIT_RUNTIME:?Run in a StarHermit K3s runtime job}
evidence=${1:-test-results/online}
mkdir -p "$evidence/alpha" "$evidence/beta"
state=$(mktemp -d)
host=
guest=
cleanup() {
  if [[ -n "$guest" ]]; then kill "$guest" 2>/dev/null || true; fi
  if [[ -n "$host" ]]; then kill "$host" 2>/dev/null || true; fi
  rm -rf "$state"
}
trap cleanup EXIT
export LP_NUM_THREADS=2
export STARHERMIT_LOCAL_PLATFORM_PORT=47478
export STARHERMIT_LOCAL_STATE="$state/local-state.json"
play() {
  local seat=$1
  STARHERMIT_RENDER_CHECK_PNG="$evidence/$seat" "$runtime" . --render-check --dev --local-platform \
    --player "$seat" --quality quantum --no-motion-blur --script tests/online/ranked-two-seats.play
}
play alpha > "$evidence/alpha.log" 2>&1 &
host=$!
for ((attempt=0; attempt<150; attempt++)); do
  if grep -q 'local platform: serving' "$evidence/alpha.log" || ! kill -0 "$host" 2>/dev/null; then break; fi
  sleep .1
done
if ! grep -q 'local platform: serving' "$evidence/alpha.log"; then cat "$evidence/alpha.log"; exit 1; fi
play beta > "$evidence/beta.log" 2>&1 &
guest=$!
result=0
wait "$guest" || result=1
guest=
wait "$host" || result=1
host=
tail -n 40 "$evidence/alpha.log" "$evidence/beta.log"
exit "$result"
