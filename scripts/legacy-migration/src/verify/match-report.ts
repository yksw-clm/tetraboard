import { lstatSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { violation } from "../errors.ts";
import { integer, object, readObject, readRows, readText, stringField } from "../jsonl.ts";
import { stagePath, workPath } from "../paths.ts";
import type { Count } from "../stages.ts";

const acceptanceOption = "--accept-rating-mismatch";
const matchId = /^[^#\s\p{Cc}][^\s\p{Cc}]*$/u;

const mismatchReasons = ["ratedWithoutChanges", "changesWithoutRated"];

// 1 行に「旧版の対局 ID」と「食い違いの種類」を空白で区切って書く。
function acceptedIds(path?: string): Map<string, string> {
  const ids = new Map<string, string>();
  if (path === undefined) return ids;
  const file = workPath(path, acceptanceOption);
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile())
    violation(acceptanceOption, 1, "通常のファイルを指定する");
  for (const [index, line] of readText(dirname(file), basename(file)).split(/\r?\n/u).entries()) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;
    const [id, reason, ...rest] = text.split(/[ \t]+/u);
    if (!id || !matchId.test(id) || !reason || !mismatchReasons.includes(reason) || rest.length)
      violation(
        acceptanceOption,
        index + 1,
        "1 行に旧版の対局 ID と食い違いの種類（ratedWithoutChanges か changesWithoutRated）を書く",
      );
    if (ids.has(id)) violation(acceptanceOption, index + 1, "対局 ID は重ならないこと");
    ids.set(id, reason);
  }
  return ids;
}

export function conversionItems(checks: Record<string, Count>): string[] {
  return Object.entries(checks)
    .filter(
      ([name, { matched, different }]) =>
        different || (name.startsWith("ratingMismatch_") && matched),
    )
    .map(([name]) => name);
}

export function matchReportCounts(
  work: string,
  counts: ReadonlyMap<string, number>,
  acceptRatingMismatch?: string,
): Record<string, Count> {
  const file = "convert-matches.json";
  const directory = stagePath(work, "reports");
  const report = readObject(directory, file);
  const location = { file, line: 1 };
  if (!object(report.byGame)) violation(file, 1, "byGame はゲームごとの件数");
  let classified = 0;
  let reportedMoved = 0;
  let unsupported = 0;
  let mismatch = 0;
  for (const row of Object.values(report.byGame)) {
    if (!object(row) || !object(row.ratingMismatch)) violation(file, 1, "ゲームごとの件数の形");
    for (const reason of [
      "moved",
      "unknown_shape",
      "unsupported_game",
      "cpu_game",
      "replay_mismatch",
    ]) {
      const count = integer(row[reason], location, reason);
      if (count < 0) violation(file, 1, "件数は非負");
      classified += count;
      if (reason === "moved") reportedMoved += count;
      if (reason === "unsupported_game") unsupported += count;
    }
    for (const reason of ["ratedWithoutChanges", "changesWithoutRated"]) {
      const count = integer(row.ratingMismatch[reason], location, reason);
      if (count < 0) violation(file, 1, "件数は非負");
      mismatch += count;
    }
  }

  const accepted = acceptedIds(acceptRatingMismatch);
  const mismatchFile = "convert-matches-rating-mismatch.jsonl";
  const details = lstatSync(join(directory, mismatchFile), { throwIfNoEntry: false })
    ? readRows(directory, mismatchFile)
    : [];
  const ids = new Set<string>();
  const unlisted: string[] = [];
  for (const input of details) {
    const id = stringField(input, "id");
    const reason = stringField(input, "reason");
    if (!matchId.test(id) || ids.has(id))
      violation(mismatchFile, input.line, "旧版の対局 ID は重ならないこと");
    ids.add(id);
    // 種類まで一覧と同じときだけ受け入れる。
    if (accepted.get(id) !== reason) unlisted.push(id);
    accepted.delete(id);
  }

  const exported = readObject(stagePath(work, "export"), "manifest.json");
  if (!object(exported.tables)) violation("manifest.json", 1, "tables は表ごとの件数");
  const complete =
    classified === exported.tables.matches && reportedMoved === counts.get("matches");
  return {
    unsupported_game: { matched: 0, different: unsupported },
    ratingMismatch_accepted: { matched: details.length - unlisted.length, different: 0 },
    // ID は手元のレポートにだけ書く。一覧の誤りや、当日に増えた食い違いを見つけるため。
    ratingMismatch_unlisted: { matched: 0, different: unlisted.length, ids: unlisted },
    ratingMismatch_unused: { matched: accepted.size, different: 0, ids: [...accepted.keys()] },
    ratingMismatch_report_count: { matched: 0, different: Math.abs(mismatch - details.length) },
    classification: { matched: Number(complete), different: Number(!complete) },
  };
}
