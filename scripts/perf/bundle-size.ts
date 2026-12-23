// 先に bun run --filter @tetraboard/web build を実行する。
// 使い方: bun scripts/perf/bundle-size.ts [--sources] ['/(app)' '/games/shogi/practice' ...]
// --sources を使うときは apps/web で bun run build --sourcemap を実行する。
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { assetSize, client, initialAssets, kib, readAsset } from "./initial-assets";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { sources: { type: "boolean" } },
});
const defaultRoutes = [
  "/(app)",
  "/(app)/games/[gameId]",
  "/(app)/games/[gameId]/rules",
  "/games/shogi/practice",
  "/games/four-shogi/practice",
  "/games/reversi/practice",
  "/games/four-reversi/practice",
  "/games/gomoku/practice",
  "/games/four-gomoku/practice",
  "/rooms/[roomId]",
  "/matches/[matchId]",
  "/(app)/users/[id]",
];

const routes = await initialAssets(positionals.length ? positionals : defaultRoutes);

function size(assets: Set<string>) {
  const { count, raw, gzip } = assetSize(assets);
  return `${count} | ${kib(raw)} | ${kib(gzip)}`;
}

const base64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeSegment(segment: string) {
  const fields: number[] = [];
  let value = 0;
  let shift = 0;
  for (const character of segment) {
    const digit = base64.indexOf(character);
    value += (digit & 31) * 2 ** shift;
    if (digit & 32) {
      shift += 5;
    } else {
      fields.push(value % 2 ? -Math.floor(value / 2) : value / 2);
      value = 0;
      shift = 0;
    }
  }
  return fields;
}

function sourceGroup(source: string) {
  const dependency = source.split("/node_modules/").at(-1)!;
  if (dependency !== source) {
    const [scope, name] = dependency.split("/");
    return scope.startsWith("@") ? `${scope}/${name}` : scope;
  }
  const workspace = source.match(/(?:^|\/)packages\/([^/]+)\//);
  if (workspace) return `packages/${workspace[1]}`;
  const lib = source.match(/(?:^|\/)src\/lib\/([^/]+)\//);
  if (lib) return `src/lib/${lib[1]}`;
  return "(ほかのソース)";
}

function attribute(file: string, groups: Map<string, number>) {
  const mapUrl = new URL(file + ".map", client);
  // Vite のプリロード用コードなど、ソースマップが出ないファイルもある。
  if (!existsSync(mapUrl)) {
    const group = "(ソースマップなし)";
    groups.set(group, (groups.get(group) ?? 0) + readAsset(file).length);
    return;
  }
  const map = JSON.parse(readFileSync(mapUrl, "utf8")) as {
    sources: string[];
    mappings: string;
  };
  const sourceGroups = map.sources.map(sourceGroup);
  const mappings = map.mappings.split(";");
  let sourceIndex = 0;
  function add(group: string, fragment: string) {
    groups.set(group, (groups.get(group) ?? 0) + Buffer.byteLength(fragment));
  }
  const lines = readAsset(file).toString("utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    let column = 0;
    let group = "(対応するソースなし)";
    const mapping = mappings[index];
    if (mapping) {
      for (const segment of mapping.split(",")) {
        const [offset, sourceDelta] = decodeSegment(segment);
        // ソースマップの列は UTF-16。切り出した部分をバイトで数える。
        add(group, line.slice(column, column + offset));
        column += offset;
        if (sourceDelta !== undefined) sourceIndex += sourceDelta;
        group = sourceDelta === undefined ? "(対応するソースなし)" : sourceGroups[sourceIndex];
      }
    }
    add(group, line.slice(column) + (index < lines.length - 1 ? "\n" : ""));
  }
}

if (
  values.sources &&
  !routes.some(({ js }) => [...js].some((file) => existsSync(new URL(file + ".map", client))))
) {
  throw new Error("JS のソースマップがない。apps/web で bun run build --sourcemap を実行する");
}

console.log(
  "| Route | JS 数 | JS 生 (KiB) | JS gzip (KiB) | CSS 数 | CSS 生 (KiB) | CSS gzip (KiB) |",
);
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const { id, js, css } of routes) console.log(`| \`${id}\` | ${size(js)} | ${size(css)} |`);

if (values.sources) {
  for (const { id, js } of routes) {
    const groups = new Map<string, number>();
    for (const file of js) attribute(file, groups);
    console.log(`\n\`${id}\` の JS（上位 15 件）\n`);
    console.log("| ソース | 生 (KiB) |");
    console.log("| --- | ---: |");
    for (const [group, bytes] of [...groups].toSorted((a, b) => b[1] - a[1]).slice(0, 15)) {
      console.log(`| ${group} | ${kib(bytes)} |`);
    }
  }
}
