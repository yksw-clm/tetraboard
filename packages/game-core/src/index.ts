// ゲームの共通の型（契約）。判断の理由は docs/adr/0002-game-contract.md にある。
//
// 対局ルームは、この型だけを通してゲームを動かす。ゲームの名前で処理を分けない。
// どの関数も純粋で、時刻と乱数は DecideContext で受け取る。

/** 席の番号。0 から数える。色や方向（先手、黒など）は、各ゲームの表示の側で決める。 */
export type Seat = number;

/** 状態を見る人。席に着いている人か、観戦している人か。 */
export type Viewer =
  | { readonly kind: "seat"; readonly seat: Seat }
  | { readonly kind: "spectator" };

/** 席がゲームから抜ける理由。どれもゲームの規則（forfeit）で処理する。 */
export type ForfeitReason = "resigned" | "left" | "timeout" | "disconnected";

/** レートの方式。計算はレートの側が方式ごとに持ち、ゲームは方式を選ぶだけ。 */
export type RatingMethod = "elo" | "skill" | "none";

/** 席ごとの順位。1 が最上位。同じ順位は引分。チーム戦では team が同じ席が同じ陣営。 */
export interface Placement {
  readonly seat: Seat;
  readonly rank: number;
  readonly team?: number;
}

/** 終局の結果。detail には、詰み、千日手、人狼の勝利など、ゲームごとの終わり方を入れる。 */
export interface Outcome<Detail> {
  readonly placements: readonly Placement[];
  readonly detail: Detail;
}

/** 判定に要る外の値。規則の関数は、時刻と乱数をここからしか受け取らない。 */
export interface DecideContext {
  /** サーバーの時刻（UNIX ミリ秒）。 */
  readonly now: number;
  /** 0 以上 1 未満の乱数。 */
  readonly random: () => number;
}

/** 操作を受け付けたら、起きた出来事（イベント）の列を返す。断るときは理由を返す。 */
export type Decision<Event, Rejection> =
  | { readonly ok: true; readonly events: readonly Event[] }
  | { readonly ok: false; readonly reason: Rejection };

/** ゲームごとに決める型の組。 */
export interface GameTypes {
  /**
   * 待機中に決める設定（三人攻撃禁止、役職の構成など）。
   * JSON に通しても変わらない値に限る。undefined の項目、Date、Map などは使わない。
   * 対局ルームは JSON で保存し、メモリでも戻した値を使う（ADR 0006）。
   */
  settings: unknown;
  /** サーバーだけが持つ、すべてを含む状態。 */
  state: unknown;
  /** プレイヤーが送る操作（着手、投票など）。 */
  action: unknown;
  /**
   * 起きた出来事。棋譜にはこれを順に残す。乱数の結果と時刻もここに入れる。
   * JSON に通しても変わらない値に限る。undefined の項目、Date、Map などは使わない。
   * 対局ルームは JSON で保存し、メモリでも戻した値を当てはめる（ADR 0006）。
   */
  event: unknown;
  /** 操作を断る理由。 */
  rejection: unknown;
  /** ある人から見える状態。 */
  view: unknown;
  /** 終局の詳細。 */
  outcomeDetail: unknown;
  /** CPU の強さ。 */
  cpuLevel: unknown;
}

export interface RatedCpuContext {
  /** 手を返すまでに使ってよい時間（ミリ秒）。別の Worker で考える段が使う。 */
  readonly timeLimitMs: number;
}

/** レート戦の CPU の段。 */
export interface RatedCpuTier {
  /** 保存した対局に残る `<ゲーム ID>-rated-<番号>-v<版>`。番号は段の名前であり、表の位置を表さない。 */
  readonly id: string;
  /** Elo または μ（σ は 1）。 */
  readonly rating: number;
}

export interface GameDefinition<T extends GameTypes, Id extends string = string> {
  // --- 説明 ---

  /** ゲーム ID。棋譜、URL、ランキングに入るので、一度決めたら変えない。 */
  readonly id: Id;
  /** 規則の版。過去の棋譜を正しく再生できなくなる変更をしたら上げる。 */
  readonly rulesVersion: number;
  /** 席の数として認める範囲。 */
  readonly seats: { readonly min: number; readonly max: number };
  readonly rating: RatingMethod;
  /** 棋譜の再生で前の手にまとめる出来事の型（パスなど）。手数と再生の区切りに使う（ADR 0195）。 */
  readonly automaticEvents?: readonly string[];
  readonly ratedRejects?: (action: T["action"]) => boolean;
  readonly defaultSettings: T["settings"];

  // --- 外から来た値の確認 ---

  /** 送られてきた設定を確かめる。正しくなければ null。 */
  readonly parseSettings: (input: unknown) => T["settings"] | null;
  /** 送られてきた操作を確かめる。形が正しくなければ null。規則に合うかは decide で確かめる。 */
  readonly parseAction: (input: unknown) => T["action"] | null;

  // --- 状態の作り方 ---

  /** 何も起きていない状態を作る。乱数を使わない。 */
  readonly initialState: (settings: T["settings"], seatCount: number) => T["state"];
  /** 開始のときの出来事（配牌、役職の配布、先手の抽選など）を作る。乱数はここで使う。 */
  readonly setup: (state: T["state"], ctx: DecideContext) => readonly T["event"][];
  /** 出来事を 1 つ状態に当てはめる。乱数も時刻も使わない。棋譜の再生はこれを順に呼ぶだけ。 */
  readonly apply: (state: T["state"], event: T["event"]) => T["state"];

  // --- 進行 ---

  /**
   * 今、操作を待っている席。将棋なら手番の 1 席、人狼の投票なら生きている全員。
   * 誰も待っていないとき（時間の経過を待つとき、終局後）は空。
   */
  readonly pendingSeats: (state: T["state"]) => readonly Seat[];
  /** ADR 0133。詳しい戦績の先手・後手に使う。席順に 1 から数え、開始前は null。 */
  readonly turnOrder?: (state: T["state"]) => readonly number[] | null;
  /** ADR 0176。席ごとの撃破数。撃破を数えない局は null。 */
  readonly knockouts?: (
    state: T["state"],
    events: readonly T["event"][],
  ) => readonly number[] | null;
  /** ADR 0188。席ごとの戦法のビット（0 以上の整数）。戦法を数えない局は null。 */
  readonly tactics?: (record: {
    readonly settings: T["settings"];
    readonly events: readonly T["event"][];
  }) => readonly number[] | null;
  /** 操作を確かめ、受け付けるなら出来事を返す。状態は変えない。 */
  readonly decide: (
    state: T["state"],
    seat: Seat,
    action: T["action"],
    ctx: DecideContext,
  ) => Decision<T["event"], T["rejection"]>;
  /** 席を抜けさせる（投了、退室、時間切れ、切断）。出来事を返す。 */
  readonly forfeit: (
    state: T["state"],
    seat: Seat,
    reason: ForfeitReason,
    ctx: DecideContext,
  ) => readonly T["event"][];
  /**
   * 次に時間で何かが起きる時刻（持ち時間の切れ目、昼の議論の終わりなど）。なければ null。
   * その時刻に達したら、対局ルームが onDeadline を呼ぶ。
   */
  readonly nextDeadline: (state: T["state"]) => number | null;
  /**
   * ctx.now が nextDeadline の時刻以後のときだけ呼ばれ、そのときの出来事を返す。
   * 返した出来事を当てはめたあとの nextDeadline は null か ctx.now より後でなければならない。
   * この条件を満たさないと、対局ルームは同じ期限で起き続けないよう、その期限を Alarm の時刻から外し、エラーを記録する。
   */
  readonly onDeadline: (state: T["state"], ctx: DecideContext) => readonly T["event"][];
  /** 終局していれば結果を返す。 */
  readonly outcome: (state: T["state"]) => Outcome<T["outcomeDetail"]> | null;

  // --- 見せ方 ---

  /** その人に見せてよい状態だけを返す。手札や役職を隠すのはここ。 */
  readonly view: (state: T["state"], viewer: Viewer) => T["view"];

  // --- CPU ---

  /** CPU は、その席から見える状態（view）だけで手を選ぶ。隠れた情報を使わせないため。 */
  readonly cpu?: {
    /** 選べる強さ。弱い順。 */
    readonly levels: readonly T["cpuLevel"][];
    /**
     * 時計を使わず、ゲームが決めた処理量の上限で探索を打ち切る。
     * ただし、1 手目の候補を一通り評価する段は上限の外にしてよい。その段の重さは、ゲームが ADR に書く。
     * 同じ view、席、レベル、乱数列なら同じ手を返す。
     */
    readonly choose: (
      view: T["view"],
      seat: Seat,
      level: T["cpuLevel"],
      random: () => number,
    ) => T["action"] | null;
  };
  readonly ratedCpu?: {
    /** 補充で選べる段。弱い順。 */
    readonly tiers: readonly RatedCpuTier[];
    /**
     * レート戦の CPU の段がいる局の、始まる前の数えの間に 1 回呼ぶ。
     * その局の CPU の席の段の ID を渡す。失敗しても対局は始まる。
     */
    readonly warm?: (tierIds: readonly string[]) => Promise<void> | void;
    /**
     * cpu.choose と同じ約束で手を選ぶ。tiers にない ID なら例外を投げる。
     * 別の Worker で考える段のために、Promise で返してもよい。
     */
    readonly choose: (
      view: T["view"],
      seat: Seat,
      tierId: string,
      random: () => number,
      context?: RatedCpuContext,
    ) => T["action"] | null | Promise<T["action"] | null>;
  };
}

/** レート戦の CPU の段の表を確かめる。 */
export function ratedCpuProblems(
  definition: { readonly id: string; readonly rating: RatingMethod } & RatedCpuTable,
): string[] {
  const { id, rating, ratedCpu } = definition;
  if (!ratedCpu) return [];
  const { tiers } = ratedCpu;
  const problems: string[] = [];
  if (rating === "none") problems.push("レートの方式がありません");
  if (tiers.length < 2) problems.push("段が 2 つ未満です");
  const ids = new Set<string>();
  const numbers = new Set<string>();
  const prefix = `${id}-rated-`;
  for (const [index, tier] of tiers.entries()) {
    const number = tier.id.startsWith(prefix)
      ? /^([1-9]\d*)-v[1-9]\d*$/.exec(tier.id.slice(prefix.length))?.[1]
      : undefined;
    if (number === undefined) {
      problems.push(`段の ID が形式に合いません: ${tier.id}`);
    } else {
      if (numbers.has(number)) problems.push(`段の番号が重複しています: ${number}`);
      numbers.add(number);
    }
    if (ids.has(tier.id)) problems.push(`段の ID が重複しています: ${tier.id}`);
    ids.add(tier.id);
    if (!Number.isFinite(tier.rating))
      problems.push(`段のレートが有限数ではありません: ${tier.id}`);
    if (index > 0 && tier.rating <= tiers[index - 1]!.rating) {
      problems.push(`段のレートが前の段より大きくありません: ${tier.id}`);
    }
  }
  return problems;
}

type RatedCpuTable = { readonly ratedCpu?: { readonly tiers: readonly RatedCpuTier[] } };

/** ID に合う段を返す。 */
export function ratedCpuTier(definition: RatedCpuTable, id: string): RatedCpuTier | null {
  return definition.ratedCpu?.tiers.find((tier) => tier.id === id) ?? null;
}

/** 型の推論を効かせるための入口。中身はそのまま返す。 */
export function defineGame<T extends GameTypes, const Id extends string>(
  definition: GameDefinition<T, Id>,
): GameDefinition<T, Id> {
  return definition;
}

/** 棋譜。設定と席の数と出来事の列だけで、対局を最初から最後まで再現できる。 */
export interface GameRecord<T extends GameTypes, Id extends string = string> {
  readonly gameId: Id;
  readonly rulesVersion: number;
  readonly settings: T["settings"];
  readonly seatCount: number;
  readonly events: readonly T["event"][];
}

/** 棋譜を再生して、最後の状態を返す。規則の版が違う棋譜は再生しない。 */
export function replay<T extends GameTypes, Id extends string>(
  definition: GameDefinition<T, Id>,
  record: GameRecord<T, Id>,
): T["state"] {
  if (record.gameId !== definition.id) {
    throw new Error(
      `ゲームが違います: ${record.gameId} を ${definition.id} で再生しようとしました`,
    );
  }
  if (record.rulesVersion !== definition.rulesVersion) {
    throw new Error(
      `規則の版が違います: 棋譜は ${record.rulesVersion}、規則は ${definition.rulesVersion} です`,
    );
  }
  return record.events.reduce(
    (state, event) => definition.apply(state, event),
    definition.initialState(record.settings, record.seatCount),
  );
}

export * from "./clock.ts";

export { seededRandom } from "./random.ts";

/** 棋譜の先頭を 0 とし、自動の出来事は前の手にまとめる。 */
export function replayMoveCount(
  def: { readonly automaticEvents?: readonly string[] },
  events: readonly { type: string }[],
): number | null {
  if (events[0]?.type !== "started") return null;
  return events
    .slice(1)
    .reduce(
      (moves, event, index) =>
        moves + Number(index === 0 || !def.automaticEvents?.includes(event.type)),
      0,
    );
}
