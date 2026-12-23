<script lang="ts">
  import { startingLowTime, startingTime } from "#lib/room/presentation.ts";
  import { useStoneLookStyle } from "#lib/games/shared/stone-look.ts";
  import { squareName } from "../shared/square";
  import * as rules from "@tetraboard/four-reversi/settings";
  import {
    SIZE as size,
    colors as colorOrder,
    initialBoard,
    type Color,
    type FourReversiView,
    type Square,
  } from "@tetraboard/four-reversi";
  import CellBoard from "@tetraboard/stone-ui/CellBoard";
  import StoneBadge from "@tetraboard/stone-ui/StoneBadge";
  import { colorNames } from "@tetraboard/stone-ui/colors";
  import type { GameView, GameViewProps, SeatNote } from "#lib/room/game-view.ts";
  import { waitingNote } from "../shared/mode";
  import { forfeitCopy, resolveMatchSettings, timeControlLabels } from "../shared/presentation";
  import { cpuOptions, describeResult, orderSeats, shape } from "./presentation";

  let { snapshot, ready, act, children }: GameViewProps = $props();

  // 待合せでは規則の初期配置だけを見せる。席と色の対応は開始時に届くので、仮に席の番号の順に色を当てる。
  const preview = { board: initialBoard(0, 1, 2, 3), colors: colorOrder };

  const game = $derived(snapshot.game as FourReversiView | null);
  const colors = $derived(game?.colors ?? null);
  const ownSeat = $derived(snapshot.yourSeat ?? null);
  const order = $derived(orderSeats(colors, ownSeat));
  const notes: (SeatNote | undefined)[] = $derived(
    Array.from({ length: snapshot.seatCount }, (_, seat) => {
      const outIndex = game?.eliminated.findIndex((entry) => entry.seat === seat) ?? -1;
      const out = game?.eliminated[outIndex];
      if (out)
        return {
          kind: "out",
          ...forfeitCopy[out.reason],
          rank: game?.mode === "singles" ? snapshot.seatCount - outIndex : undefined,
        };
      if (game?.passed.includes(seat)) return { kind: "info", label: "パス" };
      return undefined;
    }),
  );
  const allowResign = $derived(ownSeat !== null && notes[ownSeat]?.kind !== "out");
  const playable = $derived(
    ready && snapshot.status === "playing" && allowResign && game?.turn === ownSeat,
  );
  const marks = $derived(playable ? (game?.legalMoves ?? []) : []);
  const shown = $derived(
    colors && game ? { board: game.board, colors } : snapshot.status === "waiting" ? preview : null,
  );
  const stones = $derived(
    shown
      ? shown.board.flatMap((seat, index) => {
          const color = seat === null ? undefined : shown.colors[seat];
          return color ? [{ x: index % size, y: Math.floor(index / size), color }] : [];
        })
      : [],
  );
  const counts = $derived.by(() => {
    const totals: Record<Color, number> = { black: 0, white: 0, red: 0, blue: 0 };
    for (const { color } of stones) totals[color]++;
    return totals;
  });
  const settings = $derived(
    resolveMatchSettings(snapshot.settings, rules, snapshot.status === "waiting" ? null : game),
  );
  const labels = $derived(timeControlLabels(settings.mode, settings.timeControl));
  const result = $derived(snapshot.outcome ? describeResult(snapshot.outcome) : undefined);

  function canPlace({ x, y }: Square) {
    return marks.some((mark) => mark.x === x && mark.y === y);
  }
  function onSquare(square: Square) {
    if (canPlace(square)) act({ type: "place", ...square });
  }
  function squareLabel({ x, y }: Square) {
    const base = squareName({ x, y });
    const seat = game?.board[y * size + x];
    const color = seat == null ? undefined : colors?.[seat];
    if (color) return `${base} ${colorNames[color]}`;
    return canPlace({ x, y }) ? `${base} 置ける` : base;
  }

  const look = useStoneLookStyle("four-reversi");
</script>

{#snippet board()}
  <CellBoard
    {size}
    {stones}
    {marks}
    lastMove={game?.lastMove ?? undefined}
    label={squareLabel}
    onSquare={playable ? onSquare : undefined}
  />
{/snippet}
{#snippet badge(seat: number)}
  {@const color = colors?.[seat]}
  {#if color}<StoneBadge {color} count={counts[color]} />{/if}
{/snippet}
{#snippet resultBadge(seat: number)}
  {@const color = colors?.[seat]}
  {#if color}<StoneBadge {color} />{/if}
{/snippet}

{@render children({
  look: look(),
  header: { title: shape.title, icon: shape.icon, subtitle: labels.subtitle, chips: labels.chips },
  waiting: {
    settings: labels.waitingSettings,
    subtitle: labels.waitingSubtitle,
    note: waitingNote(settings.mode, "石の色（黒・白・赤・青）"),
    ready: "全員が準備完了になると、石の色を決めて対局が始まります",
    startingTime: startingTime(settings.timeControl),
    startingLow: startingLowTime(settings.timeControl),
  },
  seats: { order, notes, badge, resultBadge, clock: game?.clock },
  seatCount: snapshot.seatCount,
  moves: game?.moveCount ?? null,
  cpuOptions,
  board: { render: board },
  result,
  play: {
    allowResign,
    detail: playable ? `自分の番です。置ける場所は ${marks.length} か所です` : undefined,
  },
} satisfies GameView)}
