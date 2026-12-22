#!/usr/bin/env bash
# apt で取り寄せた .deb が、取り寄せの直後に取った sha256 の一覧と同じときだけ cache に保存する。
set -euo pipefail

: "${PLAYWRIGHT_DEB_CACHE:?PLAYWRIGHT_DEB_CACHE is required}"
: "${GITHUB_OUTPUT:?GITHUB_OUTPUT is required}"
manifest=/var/lib/playwright-ci/debs.sha256

save=false
shopt -s nullglob
archives=("$PLAYWRIGHT_DEB_CACHE"/*.deb)
if ! sudo test -s "$manifest"; then
  printf 'No .deb was downloaded with apt; nothing to save.\n'
elif ((${#archives[@]} == 0)); then
  printf '::warning::The Playwright .deb cache directory is empty; not saving it.\n'
else
  expected=$(sudo cat "$manifest" | sed 's#  .*/#  #' | sort)
  actual=$(cd "$PLAYWRIGHT_DEB_CACHE" && sha256sum -- *.deb | sort)
  if [[ $expected == "$actual" ]]; then
    save=true
    printf 'Verified %d .deb files against the list taken right after download.\n' "${#archives[@]}"
  else
    printf '::warning::The Playwright .deb cache does not match the list taken right after download; not saving it.\n'
    diff <(printf '%s\n' "$expected") <(printf '%s\n' "$actual") || true
  fi
fi
printf 'save=%s\n' "$save" >> "$GITHUB_OUTPUT"
