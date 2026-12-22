#!/usr/bin/env bash
set -euo pipefail

cd "${RUNNER_TEMP:?RUNNER_TEMP is required}"
deadline=$((SECONDS + 180))
while [[ ! -f playwright.status && $SECONDS -lt $deadline ]]; do
  sleep 1
done

for log in playwright-setup.log playwright-deps.log playwright-install.log; do
  if [[ -f "$log" ]]; then
    printf '\n--- %s ---\n' "$log"
    cat "$log"
  fi
done

if [[ ! -f playwright.status ]]; then
  printf 'Playwright setup did not finish within 3 minutes of waiting.\n' >&2
  exit 1
fi

read -r status < playwright.status
exit "$status"
