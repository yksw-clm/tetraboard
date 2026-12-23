<script lang="ts">
  import { startingLowTime, startingTime } from "#lib/room/presentation.ts";
  import { useStoneLookStyle } from "#lib/games/shared/stone-look.ts";
  import { squareName } from "../shared/square";
  import * as rules from "@tetraboard/four-gomoku/settings";
  import type { FourGomokuView, Square } from "@tetraboard/four-gomoku";
  import { SIZE as size } from "@tetraboard/gomoku/board";
  import GoBoard from "@tetraboard/stone-ui/GoBoard";
  import StoneBadge from "@tetraboard/stone-ui/StoneBadge";
  import { colorNames } from "@tetraboard/stone-ui/colors";
  import type { GameView, GameViewProps, SeatNote } from "#lib/room/game-view.ts";
  import { waitingNote } from "../shared/mode";
  import { forfeitCopy, resolveMatchSettings, timeControlLabels } from "../shared/presentation";
  import { cpuOptions, describeResult, orderSeats, shape } from "./presentation";

  let { snapshot, ready, act, children }: GameViewProps = $props();
  const game = $derived(snapshot.game as FourGomokuView | null);
  const colors = $derived(game?.colors ?? null);
  const ownSeat = $derived(snapshot.yourSeat ?? null);
  const order = $derived(orderSeats(colors, ownSeat));
  const notes: (SeatNote | undefined)[] = $derived(
    Array.from({ length: snapshot.seatCount }, (_, seat) => {
      const out = game?.eliminated.find((entry) => entry.seat === seat);
      const ranked = game?.standings.find((entry) => entry.seat === seat);
      if (out) return { kind: "out", ...forfeitCopy[out.reason], rank: ranked?.rank };
      if (ranked?.reason === "five" && game?.end === null)
        return { kind: "info", label: `${ranked.rank}位` };
      return undefined;
    }),
  );
  const allowResign = $derived(
    ownSeat !== null &&
      game?.end === null &&
      !game?.standings.some((s) => s.seat === ownSeat) &&
      notes[ownSeat]?.kind !== "out",
  );
  const playable = $derived(
    ready && snapshot.status === "playing" && allowResign && game?.turn === ownSeat,
  );
  const stones = $derived(
    game && colors
      ? game.board.flatMap((seat, index) => {
          const color = seat === null ? undefined : colors[seat];
          return color ? [{ x: index % size, y: Math.floor(index / size), color }] : [];
        })
      : [],
  );
  const settings = $derived(
    resolveMatchSettings(snapshot.settings, rules, snapshot.status === "waiting" ? null : game),
  );
  const labels = $derived(timeControlLabels(settings.mode, settings.timeControl));
  const result = $derived(snapshot.outcome ? describeResult(snapshot.outcome) : undefined);

  function onSquare(square: Square) {
    if (game?.board[square.y * size + square.x] === null) act({ type: "place", ...square });
  }
  function squareLabel({ x, y }: Square) {
    const base = squareName({ x, y });
    const seat = game?.board[y * size + x];
    const color = seat == null ? undefined : colors?.[seat];
    return color ? `${base} ${colorNames[color]}` : base;
  }

  const look = useStoneLookStyle("four-gomoku");
</script>

{#snippet board()}
  <GoBoard
    {size}
    {stones}
    highlights={game?.lines.flat() ?? []}
    lastMove={game?.lastMove ?? undefined}
    label={squareLabel}
    onSquare={playable ? onSquare : undefined}
  />
{/snippet}
{#snippet badge(seat: number)}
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
  seats: {
    order,
    notes,
    badge,
    activeCount: game ? snapshot.seatCount - game.standings.length : undefined,
    clock: game?.clock,
  },
  seatCount: snapshot.seatCount,
  moves: game?.moveCount ?? null,
  cpuOptions,
  board: { render: board },
  result,
  play: { allowResign, detail: playable ? "自分の番です" : undefined },
} satisfies GameView)}
