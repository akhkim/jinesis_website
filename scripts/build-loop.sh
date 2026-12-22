#!/bin/sh
# Builder container entrypoint.
# Every BUILD_INTERVAL seconds: read the DB -> if the public data changed, rebuild the site into a new
# release directory and atomically switch the `current` symlink that nginx serves.
# If anything fails, the previous release stays live.
set -u

OUT="${SITE_OUT:-/srv/site}"
INTERVAL="${BUILD_INTERVAL:-86400}"
KEEP="${KEEP_RELEASES:-3}"
BUILD_ID="$(cat /app/.build-id 2>/dev/null || echo dev)"

mkdir -p "$OUT/releases"

build_once() {
  node scripts/sync-people.mjs || return 1

  # Fingerprint = public data + photo set + code version. Unchanged -> nothing to do.
  fp="$( { echo "$BUILD_ID"; cat src/generated/people.json; ls public/photos; } | sha256sum | cut -c1-16)"
  if [ -e "$OUT/current" ] && [ "$fp" = "$(cat "$OUT/.fingerprint" 2>/dev/null)" ]; then
    return 0
  fi

  echo "[build] data changed ($fp), building..."
  rm -rf dist
  ./node_modules/.bin/astro build || return 1

  rel="releases/$(date -u +%Y%m%dT%H%M%SZ)-$fp"
  cp -a dist "$OUT/$rel" || return 1
  ln -sfn "$rel" "$OUT/current.tmp" && mv -Tf "$OUT/current.tmp" "$OUT/current" || return 1
  echo "$fp" > "$OUT/.fingerprint"
  echo "[build] live: $rel"

  # Keep only the newest $KEEP releases.
  ls -1d "$OUT"/releases/*/ 2>/dev/null | sort | head -n "-$KEEP" | while read -r old; do rm -rf "$old"; done

  node scripts/purge-cloudflare.mjs || echo "[build] Cloudflare purge failed (site is updated; edge cache expires on its own)"
}

while true; do
  build_once || echo "[build] failed; keeping the current site live"
  [ "${RUN_ONCE:-0}" = "1" ] && exit 0
  sleep "$INTERVAL"
done
