import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  budgetMarkdown,
  budgetRows,
  growthWarnings,
  overBudget,
  type BundleSizes,
} from "./ci/bundle-budget";
import {
  assetSize,
  defaultRoutes,
  initialAssets,
  kib,
  practiceRoutes,
} from "./perf/initial-assets";

// 固定の予算。PR ごとに書き直さない。変えるときは ADR 0194 を見る。
const limits = new Map([
  ["/(app)", 102_400],
  ...practiceRoutes().map((id) => [id, 163_840] as const),
]);

const routes = await initialAssets([...new Set([...defaultRoutes(), ...limits.keys()])]);
const current: BundleSizes = {
  commit: process.env.GITHUB_SHA ?? null,
  routes: Object.fromEntries(routes.map(({ id, js }) => [id, assetSize(js).gzip])),
};
const { BUNDLE_SIZES_BASE, BUNDLE_SIZES_OUT, GITHUB_STEP_SUMMARY } = process.env;
const base =
  BUNDLE_SIZES_BASE && existsSync(BUNDLE_SIZES_BASE)
    ? (JSON.parse(readFileSync(BUNDLE_SIZES_BASE, "utf8")) as BundleSizes)
    : undefined;
if (BUNDLE_SIZES_OUT) writeFileSync(BUNDLE_SIZES_OUT, JSON.stringify(current) + "\n");

const rows = budgetRows(current, limits, base);
const table = budgetMarkdown(rows, base);
console.log(table);
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${table}\n\n`);

for (const { id, delta } of growthWarnings(rows)) {
  console.warn(
    `::warning title=初回の JS::${id} の初回 JS gzip は main より ${kib(delta)} KiB（${delta} B）増えました。`,
  );
}
for (const { id, gzip, limit } of overBudget(rows)) {
  console.error(
    `::error title=初回の JS::${id} の初回 JS gzip は ${kib(gzip)} KiB（${gzip} B）。上限は ${kib(limit)} KiB（${limit} B）。`,
  );
  process.exitCode = 1;
}
