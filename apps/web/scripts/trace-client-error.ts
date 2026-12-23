import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { SourceMapConsumer } from "source-map-js";

const root = fileURLToPath(new URL("../.svelte-kit/output/client", import.meta.url));
const args = process.argv.slice(2);
const input = args.length > 0 ? args.join("\n") : await Bun.stdin.text();

for (const entry of input
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)) {
  const match = /^(\/[^:]+):([1-9]\d*):([1-9]\d*)$/.exec(entry);
  const map = match && resolve(root, "." + match[1] + ".map");
  if (!match || !map?.startsWith(root + sep)) {
    console.error(entry + " → path:line:col の形で入力してください");
    continue;
  }
  try {
    const consumer = new SourceMapConsumer(await readFile(map, "utf8"));
    const original = consumer.originalPositionFor({
      line: Number(match[2]),
      column: Number(match[3]) - 1,
    });
    console.log(
      entry +
        " → " +
        (original.source === null
          ? "元の位置が見つかりません"
          : original.source + ":" + original.line + ":" + (original.column + 1)),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    console.error(entry + " → このビルドにないファイル（別のコミット）");
  }
}
