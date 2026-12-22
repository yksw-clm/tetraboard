// 外部 action がコミット SHA と版のコメントで固定されていることを確かめる（ADR 0105）。
import { Glob } from "bun";

const files = [
  ...new Glob(".github/workflows/*.{yml,yaml}").scanSync(),
  ...new Glob(".github/actions/**/action.{yml,yaml}").scanSync(),
].toSorted();
const uses = /^\s*(?:-\s+)?uses:\s*(.*)$/;
const valueAndComment = /^(?:"([^"]*)"|'([^']*)'|([^\s#"']+))(?:\s+(#.*))?\s*$/;
const pinned = /^[\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@[0-9a-f]{40}$/;
const version = /^# v\d+(?:\.\d+)*(?:\s|$)/;
const problems: string[] = [];
let count = 0;

if (files.length === 0) {
  console.error("ワークフローや action の定義ファイルが見つかりません。");
  process.exit(1);
}

for (const file of files) {
  const lines = (await Bun.file(file).text()).split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const raw = uses.exec(line)?.[1];
    if (raw === undefined) continue;
    count++;
    const parts = valueAndComment.exec(raw);
    const value = parts?.[1] ?? parts?.[2] ?? parts?.[3] ?? raw;
    if (parts && (value.startsWith("./") || (pinned.test(value) && version.test(parts[4] ?? ""))))
      continue;
    problems.push(`${file}:${index + 1}: ${value}`);
  }
}

if (count === 0) {
  console.error("検査する uses: が見つかりません。");
  process.exit(1);
}
if (problems.length > 0) {
  console.error(
    ["外部 action はコミット SHA に固定し、版をコメントに書いてください。", ...problems].join("\n"),
  );
  process.exit(1);
}
console.log(`action の固定を確認しました（${count} 件）。`);
