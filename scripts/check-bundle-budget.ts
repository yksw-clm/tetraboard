import { overBudget } from "./ci/bundle-budget";
import { assetSize, initialAssets, kib, practiceRoutes } from "./perf/initial-assets";

// 練習の画面は、ゲームごとのルートに同じ上限を当てる。いちばん重い四人将棋に合わせる。
const practiceLimit = 159_150; // 2026-12-23、TB-181 で掲示板を足したあとの四人将棋の計測値 + 3 KiB
const limits = new Map([
  ["/(app)", 102_714], // 2026-12-23、TB-181 でロビーに掲示板を、TB-178 でヘッダーにベルを足したあとの計測値 + 3 KiB
  ...practiceRoutes().map((id) => [id, practiceLimit] as const),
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
