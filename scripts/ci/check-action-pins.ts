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
const pinProblems: string[] = [];
let count = 0;

function collectUses(node: unknown, values: string[]): void {
  if (node === null || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "uses" && typeof value === "string") values.push(value);
    else collectUses(value, values);
  }
}

if (files.length === 0) {
  console.error("ワークフローや action の定義ファイルが見つかりません。");
  process.exit(1);
}

for (const file of files) {
  const source = await Bun.file(file).text();
  const yamlValues: string[] = [];
  collectUses(Bun.YAML.parse(source), yamlValues);
  const lineValues: string[] = [];
  const lines = source.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const raw = uses.exec(line)?.[1];
    if (raw === undefined) continue;
    const parts = valueAndComment.exec(raw);
    const value = parts?.[1] ?? parts?.[2] ?? parts?.[3] ?? raw;
    lineValues.push(value);
    if (parts && (value.startsWith("./") || (pinned.test(value) && version.test(parts[4] ?? ""))))
      continue;
    pinProblems.push(`${file}:${index + 1}: ${value}`);
  }
  if (
    yamlValues.length !== lineValues.length ||
    yamlValues.some((value, index) => value !== lineValues[index])
  ) {
    problems.push(
      `${file}: 読めない書き方の uses: があります（flow 形式、引用符つきのキー、折り返しなど）。1 行に \`uses: owner/repo@SHA # vX.Y.Z\` の形で書いてください。`,
    );
  }
  count += yamlValues.length;
}

if (pinProblems.length > 0) {
  problems.push(
    "外部 action はコミット SHA に固定し、版をコメントに書いてください。",
    ...pinProblems,
  );
}
if (count === 0) problems.push("検査する uses: が見つかりません。");
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`action の固定を確認しました（${count} 件）。`);
