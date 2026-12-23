import { existsSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { lobbyGames } from "../../apps/web/src/lib/lobby/catalog.ts";

type Assets = { imports: string[]; stylesheets: string[] };
type Manifest = {
  client: Assets;
  nodes: (() => Promise<Assets>)[];
  routes: { id: string; page: { layouts: (number | undefined)[]; leaf: number } | null }[];
};
const output = new URL("../../apps/web/.svelte-kit/output/", import.meta.url);
export const client = new URL("client/", output);

/** 練習のルート。練習できるゲームごとにある（ADR 0146）。 */
export function practiceRoutes(): string[] {
  return lobbyGames.filter((game) => game.canAddCpu).map(({ id }) => `/games/${id}/practice`);
}

export function defaultRoutes(): string[] {
  return [
    "/(app)",
    "/(app)/games/[gameId]",
    "/(app)/games/[gameId]/rules",
    ...practiceRoutes(),
    "/rooms/[roomId]",
    "/matches/[matchId]",
    "/(app)/users/[id]",
  ];
}

export async function initialAssets(ids: readonly string[]) {
  const manifestUrl = new URL("server/manifest.js", output);
  if (!existsSync(manifestUrl)) {
    throw new Error("ビルドの出力がない。bun run --filter @tetraboard/web build を実行する");
  }
  const { manifest } = (await import(manifestUrl.href)) as { manifest: Manifest };

  const routes = [];
  for (const id of ids) {
    const page = manifest.routes.find((route) => route.id === id)?.page;
    if (!page) throw new Error(`ページの route が見つからない: ${id}`);
    const js = new Set(manifest.client.imports);
    const css = new Set(manifest.client.stylesheets);
    for (const index of [...page.layouts, page.leaf]) {
      if (index === undefined) continue;
      const node = await manifest.nodes[index]();
      for (const file of node.imports) js.add(file);
      for (const file of node.stylesheets) css.add(file);
    }
    routes.push({ id, js, css });
  }
  return routes;
}

const files = new Map<string, Buffer>();
export function readAsset(file: string) {
  let bytes = files.get(file);
  if (!bytes) {
    bytes = readFileSync(new URL(file, client));
    files.set(file, bytes);
  }
  return bytes;
}

export const kib = (bytes: number) => (bytes / 1024).toFixed(1);
export function assetSize(assets: Set<string>) {
  let raw = 0;
  let gzip = 0;
  for (const file of assets) {
    const bytes = readAsset(file);
    raw += bytes.length;
    gzip += gzipSync(bytes).length;
  }
  return { count: assets.size, raw, gzip };
}
