import { kib } from "../perf/initial-assets";

export type BundleSizes = { commit: string | null; routes: Record<string, number> };
type BundleSize = { id: string; gzip: number; limit?: number; delta?: number };

export function overBudget(sizes: readonly BundleSize[]) {
  return sizes.filter(
    (size): size is BundleSize & { limit: number } =>
      size.limit !== undefined && size.gzip > size.limit,
  );
}

export function growthWarnings(sizes: readonly BundleSize[]) {
  return sizes.filter(
    (size): size is BundleSize & { delta: number } =>
      size.delta !== undefined && size.delta >= 2048,
  );
}

export function budgetRows(
  current: BundleSizes,
  limits: ReadonlyMap<string, number>,
  base?: BundleSizes,
) {
  return Object.entries(current.routes).map(([id, gzip]) => {
    const previous = base?.routes[id];
    return {
      id,
      gzip,
      limit: limits.get(id),
      delta: previous === undefined ? undefined : gzip - previous,
    };
  });
}

export function budgetMarkdown(rows: readonly BundleSize[], base?: BundleSizes) {
  return [
    "### 初回の JS",
    "",
    `比較元のコミット: ${base?.commit ? "`" + base.commit + "`" : "—"}`,
    "",
    "| Route | gzip (KiB) | 予算 (KiB) | 残り (KiB) | main との差 (KiB) |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...rows.map(({ id, gzip, limit, delta }) => {
      const budget = limit === undefined ? "—" : kib(limit);
      const remaining = limit === undefined ? "—" : kib(limit - gzip);
      const change = delta === undefined ? "—" : (delta > 0 ? "+" : "") + kib(delta);
      return `| \`${id}\` | ${kib(gzip)} | ${budget} | ${remaining} | ${change} |`;
    }),
  ].join("\n");
}
