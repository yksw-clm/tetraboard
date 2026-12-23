import { overBudget } from "./ci/bundle-budget";
import { assetSize, initialAssets, kib } from "./perf/initial-assets";

const limits = new Map([
  ["/(app)", 97_964], // 2026-12-23、TB-121 の通常ビルドの計測値 + 3 KiB
  ["/games/shogi/practice", 152_033], // 2026-12-23、TB-121 の規則先読み後の通常ビルドの計測値 + 3 KiB
  ["/games/four-shogi/practice", 159_311], // 2026-12-23、同上
  ["/games/reversi/practice", 147_936], // 2026-12-23、同上
  ["/games/four-reversi/practice", 148_292], // 2026-12-23、同上
  ["/games/gomoku/practice", 149_178], // 2026-12-23、同上
  ["/games/four-gomoku/practice", 149_435], // 2026-12-23、同上
]);

const routes = await initialAssets([...limits.keys()]);
const sizes = routes.map(({ id, js }) => ({
  id,
  gzip: assetSize(js).gzip,
  limit: limits.get(id)!,
}));

for (const { id, gzip, limit } of overBudget(sizes)) {
  console.error(
    `${id} の初回 JS gzip は ${kib(gzip)} KiB（${gzip} B）。上限は ${kib(limit)} KiB（${limit} B）。`,
  );
  process.exitCode = 1;
}
