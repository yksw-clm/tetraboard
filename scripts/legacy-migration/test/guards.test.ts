import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { remoteBucketNames } from "../src/avatars/bucket.ts";
import { checkWriteTarget, databaseFingerprint, remoteWriteNames } from "../src/guards.ts";
import { repository } from "../src/paths.ts";

const remoteId = "fictional-target";
const real = {
  synthetic: false,
  sourceD1Fingerprint: databaseFingerprint("fictional-source"),
};

test.each([
  ["tetraboard-prod", false],
  ["tetraboard-staging-apac", true],
] as const)("%s は手順で指定したデータだけ書ける", (remoteName, synthetic) => {
  const target = { remoteName, remoteId };
  expect(() => checkWriteTarget(synthetic ? { synthetic } : real, target, "")).not.toThrow();
  expect(() => checkWriteTarget(synthetic ? real : { synthetic: true }, target, "")).toThrow(
    "書き込み先は",
  );
});

test.each([
  "tetraboard-staging",
  "tetraboard-prod-copy",
  "TetraBoard-prod",
  "tetraboard-staging-apac ",
  "",
])("手順にない名前 %j には書けない", (remoteName) => {
  for (const source of [real, { synthetic: true }])
    expect(() => checkWriteTarget(source, { remoteName, remoteId }, "")).toThrow("書き込み先は");
});

test("読み取り元と同じ D1 は、許された名前でも書けない", () => {
  const target = { remoteName: "tetraboard-prod", remoteId: "FICTIONAL-SOURCE" };
  expect(() => checkWriteTarget(real, target, "")).toThrow("旧版の読み取り元の D1");
  expect(() => checkWriteTarget(real, { ...target, remoteId }, remoteId)).toThrow(
    "旧版の読み取り元の D1",
  );
  expect(() =>
    checkWriteTarget(
      { synthetic: true },
      { remoteName: "tetraboard-staging-apac", remoteId },
      remoteId,
    ),
  ).toThrow("旧版の読み取り元の D1");
});

test("指紋のない実データはローカルにだけ書ける", () => {
  const meta = { synthetic: false };
  expect(() => checkWriteTarget(meta, { remoteName: "tetraboard-prod", remoteId }, "")).toThrow(
    "読み取り元の D1 の指紋が必要",
  );
  expect(() => checkWriteTarget(meta, { local: true }, "")).not.toThrow();
});

test("手元の印がない D1 や、手元の印とリモートの名前が両方ある D1 はリモートとして確かめる", () => {
  expect(() => checkWriteTarget({ synthetic: true }, {}, "")).toThrow("D1 の名前が必要");
  expect(() =>
    checkWriteTarget(
      { synthetic: false },
      { local: true, remoteName: "tetraboard-prod", remoteId },
      "",
    ),
  ).toThrow("読み取り元の D1 の指紋が必要");
  expect(() =>
    checkWriteTarget({ synthetic: true }, { local: true, remoteName: "other", remoteId }, ""),
  ).toThrow("書き込み先は");
});

test("書き込み先の D1 の名前は切り替えとリハーサルの手順に合わせる", () => {
  const names = new Set(
    ["cutover.md", "legacy-migration.md"].flatMap((file) =>
      [
        ...readFileSync(join(repository, "docs", file), "utf8").matchAll(
          /--database-name (tetraboard-[a-z-]+) --remote/gu,
        ),
      ].map((match) => match[1]),
    ),
  );
  expect(names).toEqual(new Set([...remoteWriteNames.synthetic, ...remoteWriteNames.real]));
});

test("画像の書き込み先のバケットの名前は切り替えとリハーサルの手順に合わせる", () => {
  // 手順書のコマンドのうち、リモートを指すものだけを見る。
  const names = new Set(
    ["cutover.md", "legacy-migration.md"].flatMap((file) =>
      [...readFileSync(join(repository, "docs", file), "utf8").matchAll(/`([^`]*)`/gu)]
        .map((command) => command[1]!)
        .filter((command) => command.includes("--remote"))
        .flatMap((command) => [...command.matchAll(/--bucket (tetraboard-[a-z-]+)/gu)])
        .map((match) => match[1]),
    ),
  );
  expect(names).toEqual(new Set([...remoteBucketNames.synthetic, ...remoteBucketNames.real]));
});
