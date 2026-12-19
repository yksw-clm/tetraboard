<script lang="ts">
  import type { Color, FourReversiView, Square } from "@tetraboard/four-reversi";
  import CellBoard from "@tetraboard/stone-ui/CellBoard";
  import StoneBadge from "@tetraboard/stone-ui/StoneBadge";
  import { colorNames } from "@tetraboard/stone-ui/colors";
  import type { GameView, GameViewProps, SeatNote } from "#lib/room/game-view.ts";
  import { forfeitCopy, timeControlLabels } from "../shared/presentation";
  import { cpuOptions, describeResult, orderSeats, shape } from "./presentation";

  let { snapshot, ready, act, children }: GameViewProps = $props();

  const size = 8;
  // 待合せでは規則の初期配置だけを見せる。席と色の対応は開始時に届く。
  const preview: readonly (Square & { color: Color })[] = [
    { x: 3, y: 2, color: "black" },
    { x: 4, y: 3, color: "black" },
    { x: 3, y: 4, color: "white" },
    { x: 4, y: 5, color: "white" },
    { x: 3, y: 3, color: "red" },
    { x: 2, y: 4, color: "red" },
    { x: 5, y: 3, color: "blue" },
    { x: 4, y: 4, color: "blue" },
  ];
  const waitingTime = { mainMs: 300000, byoyomiMs: 30000 };

  const game = $derived(snapshot.game as FourReversiView | null);
  const colors = $derived(game?.colors ?? null);
  const ownSeat = $derived(snapshot.yourSeat ?? null);
  const order = $derived(orderSeats(colors, ownSeat));
  const notes: (SeatNote | undefined)[] = $derived(
    Array.from({ length: snapshot.seatCount }, (_, seat) => {
      const out = game?.eliminated.find((entry) => entry.seat === seat);
      if (out) return { kind: "out", ...forfeitCopy[out.reason] };
      if (game?.passed.includes(seat)) return { kind: "info", label: "パス" };
      return undefined;
    }),
  );
  const allowResign = $derived(ownSeat !== null && notes[ownSeat]?.kind !== "out");
  const playable = $derived(
    ready && snapshot.status === "playing" && allowResign && game?.turn === ownSeat,
  );
  const marks = $derived(playable ? (game?.legalMoves ?? []) : []);
  const stones = $derived(
    colors && game
      ? game.board.flatMap((seat, index) => {
          const color = seat === null ? undefined : colors[seat];
          return color ? [{ x: index % size, y: Math.floor(index / size), color }] : [];
        })
      : snapshot.status === "waiting"
        ? preview
        : [],
  );
  const counts = $derived.by(() => {
    const totals: Record<Color, number> = { black: 0, white: 0, red: 0, blue: 0 };
    for (const { color } of stones) totals[color]++;
    return totals;
  });
  const labels = $derived(
    timeControlLabels(game?.mode ?? "singles", game?.clock.timeControl ?? waitingTime),
  );
  const result = $derived(snapshot.outcome ? describeResult(snapshot.outcome) : undefined);

  function canPlace({ x, y }: Square) {
    return marks.some((mark) => mark.x === x && mark.y === y);
  }
  function onSquare(square: Square) {
    if (canPlace(square)) act({ type: "place", ...square });
  }
  function squareLabel({ x, y }: Square) {
    const base = `${String.fromCharCode(65 + x)}${y + 1}`;
    const seat = game?.board[y * size + x];
    const color = seat == null ? undefined : colors?.[seat];
    if (color) return `${base} ${colorNames[color]}`;
    return canPlace({ x, y }) ? `${base} 置ける` : base;
  }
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
  header: { title: shape.title, icon: shape.icon, subtitle: labels.subtitle, chips: labels.chips },
  waiting: {
    subtitle: labels.waitingSubtitle,
    note: "石の色（黒・白・赤・青）は始めるときに抽選で決まります。",
    ready: "ホストが始めると、石の色を決めて対局が始まります",
    startingTime: game?.clock.timeControl.mainMs ?? waitingTime.mainMs,
  },
  seats: { order, notes, badge, resultBadge, clock: game?.clock },
  seatCount: snapshot.seatCount,
  cpuOptions,
  board: { render: board },
  result,
  play: {
    allowResign,
    detail: playable ? `あなたの番です。置ける場所は ${marks.length} か所です` : undefined,
  },
} satisfies GameView)}
