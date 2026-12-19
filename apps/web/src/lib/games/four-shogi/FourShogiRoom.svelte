<script lang="ts">
  import type { FourShogiView, Position, Side } from "@tetraboard/four-shogi";
  import Board from "@tetraboard/shogi-ui/Board";
  import HandStand from "@tetraboard/shogi-ui/HandStand";
  import PromotionDialog from "@tetraboard/shogi-ui/PromotionDialog";
  import type { GameView, GameViewProps } from "#lib/room/game-view.ts";
  import {
    title,
    cpuOptions,
    describeResult,
    eliminationCopy,
    directions,
    pieceAngle,
    pieceNames,
    rotate,
    sameSquare,
    selectedActions,
    sides,
    unrotate,
    type Play,
    type Selection,
  } from "./presentation";

  let { snapshot, ready, selectionEpoch, act: sendAct, children }: GameViewProps = $props();
  // 駒台の駒の並び順（ADR 0020）。持っていない種類は詰め、向きはルームの枠が駒台の位置で決める。
  const handOrder = ["pawn", "silver", "gold", "rook"] as const;
  let selection = $state<Selection>();
  let promotion = $state<readonly Play[]>();
  const game = $derived(snapshot.game as FourShogiView | null);
  let seat = $derived(snapshot.yourSeat ?? null);
  let ownSide = $derived(seat === null ? undefined : game?.sides?.[seat]);
  let viewer: Side = $derived(ownSide ?? "south");
  let seatOrder = $derived(
    sides.map((_, index) => {
      const direction = sides[(sides.indexOf(viewer) + index) % 4]!;
      return game?.sides?.indexOf(direction) ?? index;
    }),
  );
  let badges = $derived(game?.sides?.map((side) => directions[side]) ?? []);
  const eliminations = $derived(
    game?.sides?.map((side) => {
      const entry = game?.eliminations.find((item) => item.side === side);
      return entry ? eliminationCopy[entry.reason] : undefined;
    }) ?? [],
  );
  let allowResign = $derived(ownSide !== undefined && seat !== null && !eliminations[seat]);
  let playable = $derived(
    ready && ownSide !== undefined && ownSide === game?.turn && snapshot.status === "playing",
  );
  let legal = $derived(selectedActions(game?.legalActions ?? [], selection));
  let forbidden = $derived(selectedActions(game?.forbiddenActions ?? [], selection));
  const preview = sides.flatMap((side) =>
    [
      { x: 4, y: 8, kind: "king" },
      { x: 4, y: 7, kind: "rook" },
      { x: 3, y: 8, kind: "gold" },
      { x: 5, y: 8, kind: "gold" },
      { x: 2, y: 8, kind: "silver" },
      { x: 6, y: 8, kind: "silver" },
      { x: 3, y: 7, kind: "pawn" },
      { x: 5, y: 7, kind: "pawn" },
      { x: 4, y: 6, kind: "pawn" },
    ].map(({ kind, ...position }) => ({
      ...unrotate(position, side),
      kind,
      angle: pieceAngle(side, "south"),
    })),
  );
  let rendered = $derived(
    game
      ? game.board.flatMap((row, y) =>
          row.flatMap((piece, x) =>
            piece
              ? [
                  {
                    ...rotate({ x, y }, viewer),
                    kind: piece.kind,
                    promoted: piece.promoted,
                    angle: pieceAngle(piece.side, viewer),
                    eliminated: game?.eliminations.some(({ side }) => side === piece.side),
                  },
                ]
              : [],
          ),
        )
      : snapshot.status === "waiting"
        ? preview
        : [],
  );
  let marks = $derived.by(() => {
    const destinations = new Map<number, Position & { forbidden: boolean }>();
    for (const [actions, blocked] of [
      [forbidden, true],
      [legal, false],
    ] as const) {
      for (const { to } of actions) {
        const display = rotate(to, viewer);
        destinations.set(display.y * 9 + display.x, { ...display, forbidden: blocked });
      }
    }
    return [...destinations.values()];
  });
  let detail = $derived.by(() => {
    if (!selection) return undefined;
    const piece =
      "piece" in selection
        ? selection.piece
        : game?.board[selection.from.y]?.[selection.from.x]?.kind;
    return piece ? `あなたの番です。${pieceNames[piece]}の動ける先を出しています` : undefined;
  });
  let result = $derived(game && snapshot.outcome ? describeResult(snapshot.outcome) : undefined);
  const startingTime = 300000;
  const startingByoyomi = 30000;
  const modeLabel = $derived(game?.mode === "doubles" ? "ダブルス" : "シングルス");
  const mainMinutes = $derived((game?.clock.timeControl.mainMs ?? startingTime) / 60000);
  const byoyomiSeconds = $derived((game?.clock.timeControl.byoyomiMs ?? startingByoyomi) / 1000);
  const subtitle = $derived(`${modeLabel}・${mainMinutes}分＋${byoyomiSeconds}秒`);
  const headerChips = $derived([modeLabel, `${mainMinutes}分＋秒読み${byoyomiSeconds}秒`]);
  function clear() {
    selection = undefined;
    promotion = undefined;
  }
  function act(action: Play) {
    sendAct(action);
    clear();
  }
  function onSquare(display: Position) {
    if (!playable || !game) return;
    const position = unrotate(display, viewer);
    const actions = legal.filter(({ to }) => sameSquare(to, position));
    if (actions.length > 1) {
      promotion = actions;
      return;
    }
    if (actions[0]) {
      act(actions[0]);
      return;
    }
    if (forbidden.some(({ to }) => sameSquare(to, position))) return;
    const piece = game.board[position.y]?.[position.x];
    if (
      piece &&
      piece.side === ownSide &&
      !(selection && "from" in selection && sameSquare(selection.from, position))
    ) {
      selection = { from: position };
    } else clear();
  }
  function squareLabel(display: Position) {
    const { x, y } = unrotate(display, viewer);
    const piece = game?.board[y]?.[x];
    const base = `${String.fromCharCode(65 + x)}${y + 1}`;
    const blocked = marks.find((mark) => sameSquare(mark, display))?.forbidden;
    return `${base}${piece ? ` ${directions[piece.side]}${pieceNames[piece.kind]}` : ""}${blocked ? " 禁止手" : ""}`;
  }
  $effect.pre(() => {
    // A new version, stale response, or disconnect invalidates local input.
    void selectionEpoch;
    clear();
  });
</script>

{#snippet board()}
  <Board
    pieces={rendered}
    {marks}
    lastMove={game?.lastMove ? rotate(game.lastMove.action.to, viewer) : undefined}
    selected={selection && "from" in selection ? rotate(selection.from, viewer) : undefined}
    label={squareLabel}
    onSquare={playable ? onSquare : undefined}
  />
{/snippet}
{#snippet stand(position: number)}
  {@const playerSide = sides[(sides.indexOf(viewer) + position) % 4]!}
  {@const hand = game?.discardedHands?.[playerSide] ?? game?.hands[playerSide]}
  <HandStand
    angle={position * 90}
    slots={handOrder.map((kind) => ({
      kind,
      name: pieceNames[kind]!,
      count: hand?.[kind] ?? 0,
    }))}
    selected={position === 0 && selection && "piece" in selection ? selection.piece : undefined}
    pick={position === 0 && playable
      ? (piece) =>
          (selection =
            selection && "piece" in selection && selection.piece === piece ? undefined : { piece })
      : undefined}
  />
{/snippet}
{@render children({
  title,
  subtitle,
  headerChips,
  eliminations,
  waitingSubtitle: `${startingTime / 60000}分＋${startingByoyomi / 1000}秒`,
  waitingNote: "方角（南・西・北・東）は始めるときに抽選で決まります。",
  waitingReady: "ホストが始めると、方角を決めて対局が始まります",
  startingTime,
  directions: badges,
  seatOrder,
  seatCount: snapshot.seatCount,
  clock: game?.clock,
  cpuOptions,
  board,
  stand,
  result,
  allowResign,
  detail,
  layoutClass: "shogi-layout",
  iconColors: ["var(--c-wood)", "var(--c-wood-dark)", "var(--c-piece)"],
  overlay,
} satisfies GameView)}

{#snippet overlay()}
  {#if promotion && playable}
    <PromotionDialog
      close={() => (promotion = undefined)}
      choose={(promote) => {
        const action = promotion?.find(
          (option) => option.type === "move" && option.promote === promote,
        );
        if (action) act(action);
      }}
    />
  {/if}
{/snippet}
