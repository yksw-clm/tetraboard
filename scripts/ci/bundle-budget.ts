type BundleSize = { id: string; gzip: number; limit: number };

export function overBudget(sizes: readonly BundleSize[]) {
  return sizes.filter(({ gzip, limit }) => gzip > limit);
}
