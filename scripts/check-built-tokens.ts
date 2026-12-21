import { fileURLToPath } from "node:url";
import { readDuration, readEase, readNumber } from "../packages/ui/src/motion";

const output = new URL("../apps/web/.svelte-kit/output/client/", import.meta.url);
const stylesheets = new Bun.Glob("**/*.css").scan({ cwd: fileURLToPath(output) });
const durations = new Map<string, Set<number>>();
const seen = new Set<string>();
const required = [
  "--dur-fast",
  "--dur-base",
  "--dur-slow",
  "--ease-enter",
  "--ease-exit",
  "--ease-move",
  "--exit-ratio",
  "--enter-scale",
];

for await (const stylesheet of stylesheets) {
  const css = await Bun.file(new URL(stylesheet, output)).text();
  for (const [, name, declaration] of css.matchAll(
    /(--(?:dur-[\w-]+|ease-[\w-]+|exit-ratio|enter-scale))\s*:\s*([^;}]*)/g,
  )) {
    try {
      const value = declaration.replace(/\s*!important\s*$/i, "").trim();
      if (!value) throw new Error("値がありません");
      if (name.startsWith("--dur-")) {
        const values = durations.get(name) ?? new Set<number>();
        values.add(readDuration(value));
        durations.set(name, values);
      } else if (name.startsWith("--ease-")) {
        readEase(value);
      } else {
        readNumber(value, 1);
      }
      seen.add(name);
    } catch (error) {
      throw new Error(`${stylesheet} の ${name}: ${declaration}`, { cause: error });
    }
  }
}

for (const name of required) {
  if (!seen.has(name)) throw new Error(`ビルドした CSS に ${name} がありません`);
  const values = durations.get(name);
  // 通常と動きを減らす設定の両方がビルドの出力に残っていることを確かめる。
  if (values && (!values.has(0) || ![...values].some((value) => value > 0))) {
    throw new Error(`${name} に通常と reduced-motion の両方の値が必要です`);
  }
}
