import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decide, fingerprint } from "./realtime-deploy";

function sha256(content: string) {
  return createHash("sha256").update(content).digest("hex");
}

test("ビルド出力の指紋は隠しファイルを含めて相対パス順に計算する", () => {
  const dir = mkdtempSync(join(tmpdir(), "realtime-fingerprint-"));
  try {
    const files = [
      ["worker.config.json", "{}"],
      ["bundle/entry.js", "export default {}"],
      [".metadata", "metadata"],
    ] as const;
    mkdirSync(join(dir, "bundle"));
    for (const [path, content] of files) writeFileSync(join(dir, path), content);
    const expected = sha256(
      files
        .toSorted()
        .map(([path, content]) => `${path}\0${sha256(content)}\n`)
        .join(""),
    );
    expect(fingerprint(dir)).toBe(expected);
    writeFileSync(join(dir, "worker.config.json"), '{"changed":true}');
    expect(fingerprint(dir)).not.toBe(expected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const hash = "a".repeat(64);
const current = {
  created_on: "2026-12-20T00:00:00Z",
  versions: [{ version_id: "current", percentage: 100 }],
};
const older = { ...current, created_on: "2026-12-19T00:00:00Z", versions: [] };
const matching = {
  force: false,
  fingerprint: hash,
  deploymentsJson: JSON.stringify({ deployments: [current, older] }),
  versionJson: JSON.stringify({
    annotations: { "workers/message": `realtime-fingerprint:${hash}` },
  }),
};

test("先頭が最新で単一の版に 100% を割り当て、その指紋が同じときは飛ばす", () => {
  expect(decide(matching)).toMatchObject({ deploy: false });
});

test("同じ作成日時のデプロイが後ろにあっても先頭の版を使う", () => {
  const tied = { ...older, created_on: current.created_on };
  const deploymentsJson = JSON.stringify({ deployments: [current, tied] });
  expect(decide({ ...matching, deploymentsJson })).toMatchObject({ deploy: false });
});

test("手動で必ず上げる指定があれば指紋が同じでも上げる", () => {
  expect(decide({ ...matching, force: true })).toMatchObject({ deploy: true });
});

test.each([
  ["デプロイの JSON が壊れている", { deploymentsJson: "{" }],
  ["デプロイがない", { deploymentsJson: '{"deployments":[]}' }],
  [
    "先頭の作成日時が読めない",
    { deploymentsJson: JSON.stringify({ deployments: [{ ...current, created_on: "" }] }) },
  ],
  [
    "後ろの作成日時が読めない",
    {
      deploymentsJson: JSON.stringify({
        deployments: [current, { ...older, created_on: "invalid" }],
      }),
    },
  ],
  [
    "先頭より新しいデプロイが後ろにある",
    { deploymentsJson: JSON.stringify({ deployments: [older, current] }) },
  ],
  [
    "最新のデプロイが複数の版を使っている",
    {
      deploymentsJson: JSON.stringify({
        deployments: [
          {
            created_on: "2026-12-21T00:00:00Z",
            versions: [...current.versions, { version_id: "other", percentage: 0 }],
          },
          current,
        ],
      }),
    },
  ],
  [
    "単一の版が 100% ではない",
    {
      deploymentsJson: JSON.stringify({
        deployments: [{ ...current, versions: [{ version_id: "current", percentage: 99 }] }],
      }),
    },
  ],
  ["版の JSON が壊れている", { versionJson: "" }],
  ["版のメッセージがない", { versionJson: '{"annotations":{}}' }],
  [
    "指紋が違う",
    { versionJson: '{"annotations":{"workers/message":"realtime-fingerprint:other"}}' },
  ],
] as const)("%s ときは上げる", (_name, change) => {
  expect(decide({ ...matching, ...change })).toMatchObject({ deploy: true });
});
