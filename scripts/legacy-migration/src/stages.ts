import { accountCleanupGuard, accountTables } from "./account-tables.ts";
import type { TableSchema } from "./account-tables.ts";
import { connectBucket } from "./avatars/bucket.ts";
import { cleanupAvatars, loadAvatars, verifyAvatars } from "./avatars/database.ts";
import { cleanup } from "./cleanup.ts";
import type { BatchD1, Destination } from "./d1.ts";
import { violation } from "./errors.ts";
import { load } from "./load.ts";
import { verify } from "./verify/index.ts";
import { matchReportCounts } from "./verify/match-report.ts";

export type Count = { matched: number; different: number; ids?: string[] };
export type StageDefinition = {
  source: string;
  output: string;
  reportSuffix: string;
  tables: readonly TableSchema[];
  // 初回の投入で既存行を見つけたとき、同じ値でも衝突とする。
  newRowsOnly?: true;
  conversionChecks?: (
    work: string,
    counts: ReadonlyMap<string, number>,
    acceptRatingMismatch?: string,
  ) => Record<string, Count>;
};

const tableStages = {
  accounts: { source: "convert", output: "load", reportSuffix: "", tables: accountTables },
  matches: {
    source: "convert-matches",
    output: "load-matches",
    reportSuffix: "-matches",
    newRowsOnly: true,
    conversionChecks: matchReportCounts,
    tables: [
      {
        table: "accounts",
        key: "id",
        strings: ["id"],
        integers: ["created_at"],
        allowNonempty: true,
        cleanupGuard: accountCleanupGuard,
      },
      {
        table: "legacy_record_accounts",
        key: "account_id",
        strings: ["account_id", "display_name"],
        integers: [],
        checks: [
          [
            "record_no_merge",
            "NOT EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = t.account_id OR target_account_id = t.account_id)",
          ],
          [
            "record_no_identity",
            "NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = t.account_id)",
          ],
          [
            "record_no_session",
            "NOT EXISTS (SELECT 1 FROM sessions WHERE account_id = t.account_id)",
          ],
        ],
      },
      {
        table: "deleted_accounts",
        key: "account_id",
        strings: ["account_id"],
        integers: ["deleted_at"],
        allowNonempty: true,
      },
      {
        table: "matches",
        key: "id",
        unique: [["public_id"]],
        strings: ["id", "public_id", "game_id", "settings", "outcome_detail", "origin"],
        nullableStrings: ["room_id", "rating_exclusion"],
        nullableIntegers: ["moves"],
        integers: ["rules_version", "seat_count", "started_at", "ended_at", "rated"],
        cleanupGuard:
          "NOT EXISTS (SELECT 1 FROM match_players WHERE match_id = matches.id) AND NOT EXISTS (SELECT 1 FROM match_events WHERE match_id = matches.id)",
        checks: [["legacy_match", "t.origin = 'legacy' AND t.room_id IS NULL"]],
      },
      {
        table: "match_players",
        key: "match_id",
        keyTail: ["seat"],
        strings: ["match_id", "kind"],
        nullableStrings: ["account_id", "cpu_level"],
        integers: ["seat", "rank", "ended_at"],
        nullableIntegers: ["team", "turn_order", "knockouts", "tactics"],
        checks: [
          [
            "human_account_exists",
            "t.kind <> 'human' OR EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id) OR EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = t.account_id) OR EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = t.account_id)",
          ],
        ],
      },
      {
        table: "match_events",
        key: "match_id",
        strings: ["match_id", "events"],
        integers: [],
        events: true,
      },
      {
        table: "rating_changes",
        key: "match_id",
        keyTail: ["account_id"],
        unique: [["account_id", "game_id", "games"]],
        strings: ["match_id", "account_id", "game_id"],
        integers: ["games", "created_at"],
        numbers: ["rating_before", "rating_after"],
        nullableNumbers: ["sigma_before", "sigma_after"],
      },
      {
        table: "ratings",
        key: "account_id",
        keyTail: ["game_id"],
        strings: ["account_id", "game_id"],
        integers: ["games", "updated_at"],
        numbers: ["rating"],
        nullableNumbers: ["sigma"],
        checks: [
          ["rating_account_exists", "EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id)"],
        ],
      },
      {
        table: "legacy_tournaments",
        key: "id",
        strings: ["id", "name", "game_id"],
        integers: ["number", "finalized_at"],
        nullableIntegers: ["starts_at", "ends_at"],
        unique: [["number"]],
        cleanupGuard:
          "NOT EXISTS (SELECT 1 FROM legacy_tournament_results WHERE tournament_id = legacy_tournaments.id)",
      },
      {
        table: "legacy_tournament_results",
        key: "tournament_id",
        keyTail: ["account_id"],
        strings: ["tournament_id", "account_id"],
        integers: ["rank", "points_units", "games"],
        checks: [
          ["tournament_account_exists", "EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id)"],
        ],
      },
    ],
  },
} satisfies Record<string, StageDefinition>;

// 投入の順。後片付けは逆順（docs/cutover.md、ADR 0114）。
export const migrationStages = ["accounts", "avatars", "matches"] as const;
export type MigrationStage = (typeof migrationStages)[number];
export const [accountsStage, avatarsStage] = migrationStages;
export type TableStage = keyof typeof tableStages;

export function tableStageDefinition(stage: TableStage): StageDefinition {
  return tableStages[stage];
}

export function stageTableNames(definition: StageDefinition): string[] {
  return definition.tables.map(({ table }) => table);
}

export type ConversionOptions = {
  acceptRatingMismatch?: string | undefined;
  printItems?: (items: string[]) => void;
};

type StageOptions = {
  work: string;
  force: boolean;
  flags: ReadonlyMap<string, string>;
  printItems: (items: string[]) => void;
};

type ApplyOptions = StageOptions & {
  target?: Destination | undefined;
  connect?: (() => BatchD1) | undefined;
};
type VerifyOptions = StageOptions & { target: Destination; connect: () => BatchD1 };

type StageCommands = {
  loadOptions?: readonly string[];
  verifyOptions?: readonly string[];
  cleanupOptions?: readonly string[];
  load: (options: ApplyOptions) => number | Promise<number>;
  verify: (options: VerifyOptions) => number | Promise<number>;
  cleanup: (options: ApplyOptions) => number | Promise<number>;
};

function tableCommands(stage: TableStage): StageCommands {
  const { reportSuffix } = tableStages[stage];
  const conversionOptions = stage === "matches" ? ["--accept-rating-mismatch"] : [];
  return {
    loadOptions: ["--require-empty", ...conversionOptions],
    verifyOptions: conversionOptions,
    async load({ work, force, connect, flags, printItems }) {
      const result = await load(work, force, connect, flags.has("--require-empty"), stage, {
        acceptRatingMismatch: flags.get("--accept-rating-mismatch"),
        printItems,
      });
      if (result === "ok") {
        if (stage === "matches") console.log(connect ? "投入: 成功" : "投入の SQL を作成した");
        return 0;
      }
      console.log(
        result === "collision"
          ? `事前の確かめ: 投入先の行と衝突した（reports/preflight${reportSuffix}.json を見る）`
          : `事前の確かめ: 投入先が空でない（reports/preflight${reportSuffix}.json を見る）`,
      );
      return 1;
    },
    verify({ work, force, connect, flags, printItems }) {
      const success = verify(work, force, connect(), stage, {
        acceptRatingMismatch: flags.get("--accept-rating-mismatch"),
        printItems,
      });
      console.log(
        success ? "検算: 成功" : `検算: 失敗（reports/verify${reportSuffix}.json を見る）`,
      );
      return success ? 0 : 1;
    },
    cleanup({ work, force, connect }) {
      if (cleanup(work, force, connect, stage)) return 0;
      console.log(`後片付け: 控えと行数が違う（reports/cleanup${reportSuffix}.json を見る）`);
      return 1;
    },
  };
}

function bucketName(flags: ReadonlyMap<string, string>): string {
  const name = flags.get("--bucket");
  if (name === undefined) violation("--bucket", 1, "値を指定する");
  return name;
}

// 画像の段は D1 の表に加えて R2 のオブジェクトも扱うので、独自の投入・検算・後片付けを持つ。
const avatarCommands: StageCommands = {
  verifyOptions: ["--bucket"],
  cleanupOptions: ["--bucket"],
  load({ work, force, connect }) {
    const success = loadAvatars(work, force, connect?.());
    console.log(success ? "画像の投入: 成功" : "画像の投入: 事前の確かめに失敗");
    return success ? 0 : 1;
  },
  verify({ work, flags, target, connect }) {
    const bucket = connectBucket({ local: target.local, name: bucketName(flags) });
    const success = verifyAvatars(work, connect(), bucket);
    console.log(success ? "画像の検算: 成功" : "画像の検算: 失敗");
    return success ? 0 : 1;
  },
  async cleanup({ work, force, flags, target, connect }) {
    if (!target && flags.has("--bucket"))
      violation("cleanup", 1, "接続先を指定する場合は --apply が必要");
    const bucket = target && connectBucket({ local: target.local, name: bucketName(flags) });
    const success = await cleanupAvatars(
      work,
      force,
      connect && bucket && { d1: connect(), bucket },
    );
    console.log(success ? "画像の後片付け: 成功" : "画像の後片付け: 控えと行数が違う");
    return success ? 0 : 1;
  },
};

export const stages: Record<MigrationStage, StageCommands> = {
  accounts: tableCommands("accounts"),
  avatars: avatarCommands,
  matches: tableCommands("matches"),
};
