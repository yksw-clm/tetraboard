#!/usr/bin/env bash
# CI の `check` ジョブの中身。`bun run check` と同じ検査を、待ちが少なくなる順に重ねて走らせる（TB-58）。
# - Playwright の準備の裏で、整形・lint・型・ビルドと、ブラウザの要らないテストを走らせる。
# - ブラウザの要るテストは、準備と、型・ビルドが終わってから走らせる。
#   web の型・ビルド・テストは、どれも SvelteKit の同期（.svelte-kit）と realtime のビルドを書くので、重ねない。
# どれかが落ちても、ほかの検査は最後まで走らせ、最後に失敗で終わる。
set -uo pipefail

failed=()

bash scripts/ci/playwright-start.sh chromium --only-shell || exit 1

bun run test:node > "$RUNNER_TEMP/test-node.log" 2>&1 &
node_pid=$!

bun run format:check || failed+=(format:check)
bun run lint || failed+=(lint)
bun run typecheck || failed+=(typecheck)
bun run build || failed+=(build)

if bash scripts/ci/playwright-wait.sh; then
  bun run test:browser || failed+=(test:browser)
else
  failed+=(playwright)
fi

node_status=0
wait "$node_pid" || node_status=$?
echo "::group::ブラウザの要らないテスト（test:node）"
cat "$RUNNER_TEMP/test-node.log"
echo "::endgroup::"
if [[ $node_status -ne 0 ]]; then
  grep -E 'Exited with code [1-9]' "$RUNNER_TEMP/test-node.log" || true
  failed+=(test:node)
fi

if [[ ${#failed[@]} -gt 0 ]]; then
  echo "::error::落ちた検査: ${failed[*]}"
  exit 1
fi
