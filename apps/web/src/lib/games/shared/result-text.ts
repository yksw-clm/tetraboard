import type { ForfeitReason, Seat } from "@tetraboard/game-core";

export type ResultWinner =
  | { readonly seat: Seat }
  | { readonly team: string; readonly seats: readonly Seat[] };

export type LossCause =
  | ForfeitReason
  | "dropped"
  | "checkmate"
  | "no_legal_actions"
  | "perpetual_check"
  | "impasse"
  | "invalid_declaration"
  | "no_legal_moves";

export type WinCause =
  | "five"
  | "declaration"
  | "last_player"
  | "ranked"
  | "board_full_stones"
  | "all_passed_stones";

export type ResultSummary =
  | { readonly kind: "neutral"; readonly text: string }
  | {
      readonly kind: "loss";
      readonly cause: LossCause;
      readonly loser: Seat;
      readonly winner: ResultWinner;
      readonly fallback: string;
    }
  | {
      readonly kind: "win";
      readonly cause: WinCause;
      readonly winner: ResultWinner;
      readonly fallback: string;
    };

type LossCopy = {
  self: string;
  won: (loser: string) => string;
  other: (loser: string, winner: string) => string;
};

const lossCopy = {
  resigned: {
    self: "投了しました。",
    won: (loser) => `${loser}の投了で勝ちました。`,
    other: (loser, winner) => `${loser}の投了で、${winner}の勝ちです。`,
  },
  timeout: {
    self: "時間切れになりました。",
    won: (loser) => `${loser}の時間切れで勝ちました。`,
    other: (loser, winner) => `${loser}の時間切れで、${winner}の勝ちです。`,
  },
  left: {
    self: "退室しました。",
    won: (loser) => `${loser}の退室で勝ちました。`,
    other: (loser, winner) => `${loser}の退室で、${winner}の勝ちです。`,
  },
  disconnected: {
    self: "接続が切れました。",
    won: (loser) => `${loser}の切断で勝ちました。`,
    other: (loser, winner) => `${loser}の切断で、${winner}の勝ちです。`,
  },
  dropped: {
    self: "対局から抜けました。",
    won: (loser) => `${loser}が抜けたため勝ちました。`,
    other: (loser, winner) => `${loser}が抜けたため、${winner}の勝ちです。`,
  },
  checkmate: {
    self: "詰みました。",
    won: (loser) => `${loser}が詰んで勝ちました。`,
    other: (loser, winner) => `${loser}が詰んで、${winner}の勝ちです。`,
  },
  no_legal_actions: {
    self: "合法手がなくなりました。",
    won: (loser) => `${loser}の合法手がなくなり、勝ちました。`,
    other: (loser, winner) => `${loser}の合法手がなくなり、${winner}の勝ちです。`,
  },
  no_legal_moves: {
    self: "打てる点がなくなりました。",
    won: (loser) => `${loser}の打てる点がなくなり、勝ちました。`,
    other: (loser, winner) => `${loser}の打てる点がなくなり、${winner}の勝ちです。`,
  },
  perpetual_check: {
    self: "連続王手の千日手で負けになりました。",
    won: (loser) => `${loser}の連続王手の千日手で勝ちました。`,
    other: (loser, winner) => `${loser}の連続王手の千日手で、${winner}の勝ちです。`,
  },
  impasse: {
    self: "持将棋で駒の点数が足りませんでした。",
    won: (loser) => `持将棋で${loser}の点数が足りず、勝ちました。`,
    other: (loser, winner) => `持将棋で${loser}の点数が足りず、${winner}の勝ちです。`,
  },
  invalid_declaration: {
    self: "入玉宣言の条件を満たしませんでした。",
    won: (loser) => `${loser}の入玉宣言が条件を満たさず、勝ちました。`,
    other: (loser, winner) => `${loser}の入玉宣言が条件を満たさず、${winner}の勝ちです。`,
  },
} satisfies Record<LossCause, LossCopy>;

const winCopy = {
  five: { won: "5 つ並べて勝ちました。", other: (winner) => `${winner}が 5 つ並べて勝ちました。` },
  declaration: {
    won: "入玉宣言で勝ちました。",
    other: (winner) => `${winner}が入玉宣言で勝ちました。`,
  },
  last_player: {
    won: "最後まで残って勝ちました。",
    other: (winner) => `最後まで残った${winner}の勝ちです。`,
  },
  ranked: {
    won: "順位がすべて決まりました。",
    other: (winner) => `順位がすべて決まりました。${winner}の勝ちです。`,
  },
  board_full_stones: {
    won: "盤が埋まりました。石の数で勝ちました。",
    other: (winner) => `盤が埋まりました。石の多い${winner}の勝ちです。`,
  },
  all_passed_stones: {
    won: "2 人とも置けなくなりました。石の数で勝ちました。",
    other: (winner) => `2 人とも置けなくなりました。石の多い${winner}の勝ちです。`,
  },
} satisfies Record<WinCause, { won: string; other: (winner: string) => string }>;

export function resultText(
  summary: ResultSummary,
  seatName: (seat: Seat) => string | undefined,
  ownSeat: Seat | null,
): string {
  if (summary.kind === "neutral") return summary.text;
  const { winner, fallback } = summary;
  const playerName = (seat: Seat) => {
    const name = seatName(seat);
    return name ? `${name}さん` : undefined;
  };
  const winnerName = () =>
    "seat" in winner ? playerName(winner.seat) : winner.team && `${winner.team}チーム`;
  const won =
    ownSeat !== null &&
    ("seat" in winner ? winner.seat === ownSeat : winner.seats.includes(ownSeat));

  if (summary.kind === "win") {
    const copy = winCopy[summary.cause];
    if (won) return copy.won;
    const name = winnerName();
    return name ? copy.other(name) : fallback;
  }

  const copy = lossCopy[summary.cause];
  if (ownSeat === summary.loser) {
    const name = winnerName();
    return name ? `${copy.self}${name}の勝ちです。` : fallback;
  }
  const loser = playerName(summary.loser);
  if (!loser) return fallback;
  if (won) return copy.won(loser);
  const name = winnerName();
  return name ? copy.other(loser, name) : fallback;
}
