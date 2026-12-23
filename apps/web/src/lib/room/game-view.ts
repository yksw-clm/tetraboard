import type { WaitingSetting } from "#lib/games/shared/presentation.ts";
import type { ResultSummary } from "#lib/games/shared/result-text.ts";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { Component, Snippet } from "svelte";
import type { CpuOption, DisplayClock } from "./presentation";

export type SeatNote =
  | { kind: "out"; label: string; message: string; rank?: number }
  | { kind: "info"; label: string; spoken?: string };

export type GameNotice = {
  key: string;
  label: string;
  text: string;
  emphasis: boolean;
  durationMs: number;
  visual?: Snippet;
};

export type GameView = {
  notice?: GameNotice;
  /**
   * 盤と札に効く CSS 変数（着せ替えと最後の手の印の色。ADR 0082・0150）。
   * 枠（ルーム・練習・棋譜）が外側の要素に付け、継承で盤と札に届ける。
   */
  look?: string;
  seatCount: number;
  /**
   * 進んだ手数。効果音（ADR 0069）が、着手と練習の新しい対局を見分けるのに使う。
   * 各ゲームが自分の view の型から読む。始まる前と、手数を持たない場面では null。
   */
  moves: number | null;
  header: {
    title: string;
    subtitle: string;
    chips: readonly string[];
    /** スマホの副題の先頭に足す語。省かれないよう先頭に置く。 */
    subtitlePrefix?: string;
    icon?: readonly [string, string, string];
  };
  waiting: {
    settings: readonly WaitingSetting[];
    subtitle: string;
    note: string;
    ready: string;
    startingTime: number;
    startingLow?: boolean;
  };
  seats: {
    /** 場所ごとの席。4 席は手前・左・対面・右、2 席は手前・対面の順に並べる。 */
    order: readonly number[];
    badge?: Snippet<[seat: number]>;
    resultBadge?: Snippet<[seat: number]>;
    notes: readonly (SeatNote | undefined)[];
    /** 脱落以外でも手が止まるゲームでは、まだ指している席の数。 */
    activeCount?: number;
    clock?: DisplayClock;
  };
  board: {
    render?: Snippet;
    /**
     * 札の隣の箱（駒台など）。引数は箱を置く辺の、手前から時計回りの角度
     * （0 手前、90 左、180 対面、270 右）。2 席では 0 と 180 だけ。
     * ないゲームでは、枠は箱の段を作らない。
     */
    panel?: Snippet<[angle: 0 | 90 | 180 | 270]>;
    layoutClass?: string;
    overlay?: Snippet;
  };
  play: {
    allowResign: boolean;
    detail?: string;
    actions?: readonly { label: string; onclick: () => void; disabled?: boolean }[];
  };
  cpuOptions: readonly CpuOption[];
  result?: {
    summary: ResultSummary;
    notes: ReadonlyMap<number, string>;
    stats?: ReadonlyMap<number, string>;
    teams?: ReadonlyMap<number, { label: string; stat?: string }>;
    draw: boolean;
  };
};

export type GuideSquare = { x: number; y: number };

export function sameGuideSquare(a: GuideSquare | undefined, b: GuideSquare | undefined) {
  return !!a && !!b && a.x === b.x && a.y === b.y;
}

export type BoardGuide = {
  hints: readonly GuideSquare[];
  from?: GuideSquare;
  selectedHints?: readonly GuideSquare[];
  onSelect: (selected: boolean) => void;
};

export type GameViewProps = {
  snapshot: RoomSnapshot;
  ready: boolean;
  serverTime: number;
  selectionEpoch: number;
  /** ルームに再接続するたびに変わる。練習・棋譜では渡さない。 */
  connectionEpoch?: number;
  act: (action: unknown) => void;
  guide?: BoardGuide;
  children: Snippet<[GameView]>;
};

export type GameEntry = {
  shape: {
    title: string;
    seatCount: number;
    panel: boolean;
    layoutClass?: string;
    icon?: readonly [string, string, string];
  };
  preload: readonly string[];
  component: Component<GameViewProps>;
};
