<script lang="ts">
  import { startingLowTime, startingTime } from "#lib/room/presentation.ts";
  import { useStoneLookStyle } from "#lib/games/shared/stone-look.ts";
  import { squareName } from "../shared/square";
  import type { GomokuView, Square } from "@tetraboard/gomoku";
  import { SIZE as size } from "@tetraboard/gomoku/board";
  import { forbiddenReasons, type ForbiddenReason } from "@tetraboard/gomoku/forbidden";
  import { defaultSettings, parseSettings } from "@tetraboard/gomoku/settings";
  import GoBoard from "@tetraboard/stone-ui/GoBoard";
  import StoneBadge from "@tetraboard/stone-ui/StoneBadge";
  import { colorNames } from "@tetraboard/stone-ui/colors";
  import type { GameView, GameViewProps } from "#lib/room/game-view.ts";
  import { timeControlLabels } from "../shared/presentation";
  import { cpuOptions, describeResult, forbiddenLabel, orderSeats, shape } from "./presentation";

  let { snapshot, ready, act, selectionEpoch, children }: GameViewProps = $props();
  const game = $derived(snapshot.game as GomokuView | null);
  const ownSeat = $derived(snapshot.yourSeat ?? null);
  const black = $derived(snapshot.status === "waiting" ? null : (game?.black ?? null));
  const order = $derived(orderSeats(black, ownSeat));
  const colorOf = (seat: number): "black" | "white" => (seat === (black ?? 0) ? "black" : "white");
  const board = $derived(snapshot.status === "waiting" ? [] : (game?.board ?? []));
  const stones = $derived(
    board.flatMap((seat, index) =>
      seat === null ? [] : [{ x: index % size, y: Math.floor(index / size), color: colorOf(seat) }],
    ),
  );
  const playing = $derived(snapshot.status === "playing");
  const allowResign = $derived(playing && ownSeat !== null && game?.turn === ownSeat);
  const playable = $derived(ready && allowResign);
  const forbiddenSeat = $derived(
    allowResign && game?.forbiddenRules && game.turn === black ? black : null,
  );
  const forbidden = $derived.by(() => {
    const map = new Map<number, ForbiddenReason[]>();
    if (forbiddenSeat === null) return map;
    for (let index = 0; index < board.length; index++) {
      if (board[index] !== null) continue;
      const square = { x: index % size, y: Math.floor(index / size) };
      const reasons = forbiddenReasons(board, square, forbiddenSeat);
      if (reasons.length > 0) map.set(index, reasons);
    }
    return map;
  });
  const forbiddenSquares = $derived(
    playable
      ? [...forbidden.keys()].map((index) => ({ x: index % size, y: Math.floor(index / size) }))
      : [],
  );
  let notice = $state<{ epoch: number; text: string } | null>(null);
  const timeControl = $derived(
    parseSettings(snapshot.settings)?.timeControl ??
      (snapshot.status === "waiting" ? undefined : game?.clock.timeControl) ??
      defaultSettings.timeControl,
  );
  const labels = $derived(timeControlLabels(null, timeControl));
  const result = $derived(snapshot.outcome ? describeResult(snapshot.outcome) : undefined);
  const baseDetail = $derived(
    playable
      ? forbidden.size > 0
        ? "自分の番です。× の点は禁手で打てません"
        : "自分の番です"
      : undefined,
  );
  const detail = $derived(playable && notice?.epoch === selectionEpoch ? notice.text : baseDetail);

  function onSquare(square: Square) {
    const index = square.y * size + square.x;
    if (board[index] !== null) return;
    const reasons = forbidden.get(index);
    if (reasons) {
      notice = {
        epoch: selectionEpoch,
        text: `${forbiddenLabel(reasons)}の禁手になるため、ここには打てません`,
      };
      return;
    }
    act({ type: "place", ...square });
  }
  function squareLabel({ x, y }: Square) {
    const base = squareName({ x, y });
    const seat = board[y * size + x];
    if (seat != null) return `${base} ${colorNames[colorOf(seat)]}`;
    const reasons = forbidden.get(y * size + x);
    return reasons ? `${base} 禁手（${forbiddenLabel(reasons)}）` : base;
  }

  const look = useStoneLookStyle("gomoku");
</script>

{#snippet boardView()}
  <GoBoard
    {size}
    {stones}
    forbidden={forbiddenSquares}
    highlights={game?.end?.reason === "five" ? game.end.lines.flat() : []}
    lastMove={game?.lastMove ?? undefined}
    label={squareLabel}
    onSquare={playable ? onSquare : undefined}
  />
{/snippet}
{#snippet badge(seat: number)}
  <StoneBadge color={colorOf(seat)} />
{/snippet}

{@render children({
  look: look(),
  header: { title: shape.title, icon: shape.icon, subtitle: labels.subtitle, chips: labels.chips },
  waiting: {
    settings: labels.waitingSettings,
    subtitle: labels.waitingSubtitle,
    note: "石の色（黒・白）は始めるときに抽選で決まります。黒には禁手（三三・四四・長連）があります。",
    ready: "全員が準備完了になると、石の色を決めて対局が始まります",
    startingTime: startingTime(timeControl),
    startingLow: startingLowTime(timeControl),
  },
  seats: { order, notes: [undefined, undefined], badge, clock: game?.clock },
  seatCount: snapshot.seatCount,
  moves: game?.moveCount ?? null,
  cpuOptions,
  board: { render: boardView },
  result,
  play: { allowResign, detail },
} satisfies GameView)}
