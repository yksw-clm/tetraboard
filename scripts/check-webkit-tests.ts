// 印（`.webkit`）のついたテストが WebKit で黙って漏れないことを確かめる（ADR 0019）。
// - 印のついたファイルの名前が、WebKit で拾う形（vitest.browser.ts の webkitTests）に合っていること
// - 印のついたファイルを持つパッケージに `test:webkit` のスクリプトがあること
import { Glob } from "bun";

const marked = /\.webkit\./;
const picked = /^(src|test)\/(.+\/)?[^/]+\.webkit\.svelte\.(test|spec)\.(js|ts)$/;
const problems: string[] = [];

for (const manifest of new Glob("{apps,packages}/*/package.json").scanSync()) {
  const root = manifest.slice(0, -"package.json".length);
  const files = [...new Glob("{src,test}/**/*").scanSync({ cwd: root })].filter((file) =>
    marked.test(file.split("/").pop()!),
  );
  for (const file of files) {
    if (!picked.test(file))
      problems.push(`${root}${file}: 名前を *.webkit.svelte.test.ts の形にする`);
  }
  const { scripts = {} } = (await Bun.file(manifest).json()) as {
    scripts?: Record<string, string>;
  };
  if (files.length > 0 && !scripts["test:webkit"]) {
    problems.push(`${manifest}: 印のついたテストがあるので test:webkit のスクリプトを足す`);
  }
}

if (problems.length > 0) {
  console.error(["WebKit で走らないテストがあります（ADR 0019）。", ...problems].join("\n"));
  process.exit(1);
}
