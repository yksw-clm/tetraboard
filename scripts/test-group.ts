// テストを、ブラウザの要るパッケージと要らないパッケージに分けて走らせる（TB-58）。
// CI の `check` で、ブラウザの要らないテストを Playwright の準備と重ねるために使う。
// 画面の部品のテストを持つパッケージは `test:webkit` を持つ決まりなので（ADR 0019）、それで見分ける。
// 使い方: bun scripts/test-group.ts browser|node
import { Glob } from "bun";

const group = process.argv[2];
if (group !== "browser" && group !== "node") {
  console.error("使い方: bun scripts/test-group.ts browser|node");
  process.exit(2);
}

const { workspaces } = (await Bun.file("package.json").json()) as { workspaces: string[] };
const manifests = workspaces.flatMap((pattern) => [
  ...new Glob(`${pattern}/package.json`).scanSync(),
]);

const names: string[] = [];
for (const manifest of manifests) {
  const { name, scripts = {} } = (await Bun.file(manifest).json()) as {
    name: string;
    scripts?: Record<string, string>;
  };
  if (!scripts.test) continue;
  if (Boolean(scripts["test:webkit"]) === (group === "browser")) names.push(name);
}
names.sort();

const filters = names.flatMap((name) => ["--filter", name]);
const proc = Bun.spawn(["bun", "run", "--parallel", "--no-exit-on-error", ...filters, "test"], {
  stdio: ["inherit", "inherit", "inherit"],
});
process.exit(await proc.exited);
