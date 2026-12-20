#!/usr/bin/env bash
set -euo pipefail

browser=${1:?Playwright browser is required}
shift
: "${RUNNER_TEMP:?RUNNER_TEMP is required}"
rm -f "$RUNNER_TEMP/playwright.status" "$RUNNER_TEMP/playwright.status.tmp"

# step が終わってもインストールを続け、ログは待機側の step で表示する。
nohup bash -euo pipefail -c '
  browser=$1
  shift
  bunx playwright install-deps "$browser" > "$RUNNER_TEMP/playwright-deps.log" 2>&1 &
  deps_pid=$!
  bunx playwright install "$@" "$browser" > "$RUNNER_TEMP/playwright-install.log" 2>&1 &
  install_pid=$!

  status=0
  wait "$deps_pid" || status=$?
  wait "$install_pid" || status=$?
  printf "%s\n" "$status" > "$RUNNER_TEMP/playwright.status.tmp"
  mv "$RUNNER_TEMP/playwright.status.tmp" "$RUNNER_TEMP/playwright.status"
' bash "$browser" "$@" </dev/null > "$RUNNER_TEMP/playwright-setup.log" 2>&1 &
