<script lang="ts">
  import { startingLowTime, startingTime } from "#lib/room/presentation.ts";
  import { useStoneLookStyle } from "#lib/games/shared/stone-look.ts";
  import { squareName } from "../shared/square";
  import type { ReversiView } from "@tetraboard/reversi";
  import { SIZE as size, initialBoard, type Square } from "@tetraboard/reversi/board";
  import { defaultSettings, parseSettings } from "@tetraboard/reversi/settings";
  import CellBoard from "@tetraboard/stone-ui/CellBoard";
  import StoneBadge from "@tetraboard/stone-ui/StoneBadge";
  import { colorNames } from "@tetraboard/stone-ui/colors";
  import type { GameView, GameViewProps, SeatNote } from "#lib/room/game-view.ts";
  import { timeControlLabels } from "../shared/presentation";
  import { cpuOptions, describeResult, orderSeats, shape } from "./presentation";

  let { snapshot, ready, act, children }: GameViewProps = $props();
  const preview = initialBoard(0, 1);
  const game = $derived(snapshot.game as ReversiView | null);
  const ownSeat = $derived(snapshot.yourSeat ?? null);
  const black = $derived(snapshot.status === "waiting" ? null : (game?.black ?? null));
  const order = $derived(orderSeats(black, ownSeat));
  const colorOf = (seat: number): "black" | "white" => (seat === (black ?? 0) ? "black" : "white");
  const board = $derived(snapshot.status === "waiting" ? preview : (game?.board ?? []));
  const stones = $derived(
    board.flatMap((seat, index) =>
      seat === null ? [] : [{ x: index % size, y: Math.floor(index / size), color: colorOf(seat) }],
    ),
  );

  const playing = $derived(snapshot.status === "playing");
  const notes: (SeatNote | undefined)[] = $derived(
    [0, 1].map((seat) =>
      playing && game?.passes === 1 && game.turn !== seat
        ? { kind: "info", label: "パス" }
        : undefined,
    ),
  );
  const allowResign = $derived(playing && ownSeat !== null && game?.turn === ownSeat);
  const playable = $derived(ready && allowResign);
  const marks = $derived(playable ? (game?.legalMoves ?? []) : []);
  const timeControl = $derived(
    parseSettings(snapshot.settings)?.timeControl ??
      (snapshot.status === "waiting" ? undefined : game?.clock.timeControl) ??
      defaultSettings.timeControl,
  );
  const labels = $derived(timeControlLabels(null, timeControl));
  const result = $derived(snapshot.outcome ? describeResult(snapshot.outcome) : undefined);

  function canPlace({ x, y }: Square) {
    return marks.some((mark) => mark.x === x && mark.y === y);
  }
  function onSquare(square: Square) {
    if (canPlace(square)) act({ type: "place", ...square });
  }
  function squareLabel({ x, y }: Square) {
    const base = squareName({ x, y });
    const seat = board[y * size + x];
    if (seat != null) return `${base} ${colorNames[colorOf(seat)]}`;
    return canPlace({ x, y }) ? `${base} 置ける` : base;
  }

  const look = useStoneLookStyle("reversi");
</script>

{#snippet boardView()}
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
  {@const color = colorOf(seat)}
  <StoneBadge {color} count={stones.filter((stone) => stone.color === color).length} />
{/snippet}
{#snippet resultBadge(seat: number)}
  <StoneBadge color={colorOf(seat)} />
{/snippet}

{@render children({
  look: look(),
  header: { title: shape.title, icon: shape.icon, subtitle: labels.subtitle, chips: labels.chips },
  waiting: {
    settings: labels.waitingSettings,
    subtitle: labels.waitingSubtitle,
    note: "石の色（黒・白）は始めるときに抽選で決まります。",
    ready: "全員が準備完了になると、石の色を決めて対局が始まります",
    startingTime: startingTime(timeControl),
    startingLow: startingLowTime(timeControl),
  },
  seats: { order, notes, badge, resultBadge, clock: game?.clock },
  seatCount: snapshot.seatCount,
  moves: game?.moveCount ?? null,
  cpuOptions,
  board: { render: boardView },
  result,
  play: {
    allowResign,
    detail: playable ? `自分の番です。置ける場所は ${marks.length} か所です` : undefined,
  },
} satisfies GameView)}
