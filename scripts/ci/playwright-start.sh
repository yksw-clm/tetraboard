#!/usr/bin/env bash
set -euo pipefail

browser=${1:?Playwright browser is required}
shift
: "${RUNNER_TEMP:?RUNNER_TEMP is required}"
rm -f "$RUNNER_TEMP/playwright.status" "$RUNNER_TEMP/playwright.status.tmp"

# CI の使い捨てのランナーでは、dpkg の fsync を省いて OS の依存を早く入れる。
echo force-unsafe-io | sudo tee /etc/dpkg/dpkg.cfg.d/force-unsafe-io > /dev/null

# step が終わってもインストールを続け、ログは待機側の step で表示する。
# 変数と引数は nohup で起動する Bash の中で展開する。
# shellcheck disable=SC2016
nohup bash -euo pipefail -c '
  browser=$1
  shift
  timeout --kill-after=5s 165s bash scripts/ci/playwright-deps.sh "$browser" > "$RUNNER_TEMP/playwright-deps.log" 2>&1 &
  deps_pid=$!
  {
    printf "\n--- Playwright browser download ---\n"
    time timeout --kill-after=5s 165s bunx playwright install "$@" "$browser"
  } > "$RUNNER_TEMP/playwright-install.log" 2>&1 &
  install_pid=$!

  status=0
  wait "$deps_pid" || status=$?
  wait "$install_pid" || status=$?
  printf "%s\n" "$status" > "$RUNNER_TEMP/playwright.status.tmp"
  mv "$RUNNER_TEMP/playwright.status.tmp" "$RUNNER_TEMP/playwright.status"
' bash "$browser" "$@" </dev/null > "$RUNNER_TEMP/playwright-setup.log" 2>&1 &
