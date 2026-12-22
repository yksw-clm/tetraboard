#!/usr/bin/env bash
set -euo pipefail

browser=${1:?Playwright browser is required}
: "${PLAYWRIGHT_DEB_CACHE:?PLAYWRIGHT_DEB_CACHE is required}"

# CI では man ページを引かないため、dpkg のトリガーで索引を作り直さない。
sudo rm -f /var/lib/man-db/auto-update

shopt -s nullglob
archives=("$PLAYWRIGHT_DEB_CACHE"/*.deb)
if [[ ${PLAYWRIGHT_DEB_CACHE_HIT:-} == true ]]; then
  dpkg_status=1
  if ((${#archives[@]})); then
    printf '\n--- Cached .deb install ---\n'
    dpkg_status=0
    time sudo dpkg --refuse-downgrade -i "${archives[@]}" || dpkg_status=$?
  fi

  printf '\n--- Playwright dependency dry run ---\n'
  dry_run_status=0
  time bunx playwright install-deps --dry-run "$browser" || dry_run_status=$?
  if ((dry_run_status == 0 && dpkg_status == 0)); then
    exit 0
  fi
  printf '::warning::Cached Playwright dependencies failed installation or verification. Retrying with apt.\n'
fi

# 通信が 10 秒止まったら打ち切る。一時的な通信切れは 2 回まで再試行する。
# Playwright が sudo の先で呼ぶ apt-get の update と install の両方に適用する。
# update が終わった時刻を記録し、一覧の更新とパッケージの取得・導入を別々に測る。
sudo tee /etc/apt/apt.conf.d/99-playwright-ci > /dev/null <<'APT'
Acquire::http::Timeout "10";
Acquire::https::Timeout "10";
Acquire::Retries "2";
APT::Keep-Downloaded-Packages "true";
Binary::apt-get::APT::Keep-Downloaded-Packages "true";
APT::Get::Fix-Broken "true";
APT::Update::Pre-Invoke { "date +%s > /run/playwright-apt-update-start"; };
APT::Update::Post-Invoke { "date +%s > /run/playwright-apt-update-end; echo apt-get update: $(( $(cat /run/playwright-apt-update-end) - $(cat /run/playwright-apt-update-start) ))s"; };
// cache の中身を取り寄せの直後に確定させる。dpkg に渡す前の .deb の sha256 を root だけが書ける所に残す。
DPkg::Pre-Install-Pkgs { "install -d -m 700 /var/lib/playwright-ci && grep '[.]deb$' | xargs -r sha256sum > /var/lib/playwright-ci/debs.sha256"; };
APT

# 先に空にして、この実行で取得した .deb だけをキャッシュに入れる。
sudo apt-get clean
sudo rm -f /var/lib/playwright-ci/debs.sha256
started=$(date +%s)
status=0
bunx playwright install-deps "$browser" || status=$?
finished=$(date +%s)
if [[ -f /run/playwright-apt-update-end ]]; then
  read -r updated < /run/playwright-apt-update-end
  printf 'apt-get install (download and install): %ss\n' "$((finished - updated))"
else
  printf 'apt-get update did not complete (%ss)\n' "$((finished - started))"
fi
((status == 0)) || exit "$status"

archives=(/var/cache/apt/archives/*.deb)
if ((${#archives[@]})); then
  mkdir -p "$PLAYWRIGHT_DEB_CACHE"
  cp "${archives[@]}" "$PLAYWRIGHT_DEB_CACHE/"
fi
