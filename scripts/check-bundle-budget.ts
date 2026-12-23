import { overBudget } from "./ci/bundle-budget";
import { assetSize, initialAssets, kib } from "./perf/initial-assets";

const limits = new Map([
  ["/(app)", 97_964], // 2026-12-23、TB-121 の通常ビルドの計測値 + 3 KiB
  ["/games/[gameId]/practice", 145_129], // 2026-12-23、TB-121 の通常ビルドの計測値 + 3 KiB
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
