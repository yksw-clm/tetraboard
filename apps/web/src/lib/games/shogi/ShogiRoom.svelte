<script lang="ts">
  import type { HandPieceKind, PlayAction, Position, ShogiView, Side } from "@tetraboard/shogi";
  import { createInitialBoard } from "@tetraboard/shogi/board";
  import { defaultSettings, parseSettings } from "@tetraboard/shogi/settings";
  import Board from "@tetraboard/shogi-ui/Board";
  import HandStand from "@tetraboard/shogi-ui/HandStand";
  import PromotionDialog from "@tetraboard/shogi-ui/PromotionDialog";
  import type { GameView, GameViewProps } from "#lib/room/game-view.ts";
  import { timeControlLabels } from "../shared/presentation";
  import {
    cpuOptions,
    describeResult,
    handOrder,
    orderSeats,
    pieceNames,
    rotate,
    sameSquare,
    seatNotes,
    shape,
  } from "./presentation";

  let { snapshot, ready, selectionEpoch, act: sendAct, children }: GameViewProps = $props();
  const preview = createInitialBoard().board;
  let selection = $state<{ from: Position } | { piece: HandPieceKind }>();
  let promotion = $state<readonly PlayAction[]>();

  const waiting = $derived(snapshot.status === "waiting");
  const game = $derived(waiting ? null : (snapshot.game as ShogiView | null));
  const ownSeat = $derived(snapshot.yourSeat ?? null);
  const ownSide = $derived(ownSeat === null ? undefined : game?.sides?.[ownSeat]);
  const viewer: Side = $derived(ownSide ?? "south");
  const order = $derived(orderSeats(game?.sides ?? null, ownSeat));
  const notes = $derived(seatNotes(game));
  const allowResign = $derived(
    snapshot.status === "playing" && ownSide !== undefined && game?.turn === ownSide,
  );
  const playable = $derived(ready && allowResign);
  const board = $derived(waiting ? preview : (game?.board ?? []));
  const pieces = $derived(
    board.flatMap((row, y) =>
      row.flatMap((piece, x) =>
        piece
          ? [
              {
                ...rotate({ x, y }, viewer),
                kind: piece.kind,
                promoted: piece.promoted,
                angle: piece.side === viewer ? 0 : 180,
              },
            ]
          : [],
      ),
    ),
  );
  const legal = $derived.by(() => {
    const selected = selection;
    if (!playable || !game || !selected) return [];
    return game.legalActions.filter((action) =>
      action.type === "move"
        ? "from" in selected && sameSquare(selected.from, action.from)
        : "piece" in selected && selected.piece === action.piece,
    );
  });
  const marks = $derived([
    ...new Map(legal.map(({ to }) => [to.y * 9 + to.x, rotate(to, viewer)])).values(),
  ]);
  const selectedPiece = $derived(
    !playable || !selection
      ? undefined
      : "piece" in selection
        ? selection.piece
        : board[selection.from.y]?.[selection.from.x]?.kind,
  );
  const detail = $derived(
    selectedPiece
      ? `あなたの番です。${pieceNames[selectedPiece]}の動ける先を出しています`
      : undefined,
  );
  const timeControl = $derived(
    parseSettings(snapshot.settings)?.timeControl ??
      game?.clock.timeControl ??
      defaultSettings.timeControl,
  );
  const labels = $derived(timeControlLabels(null, timeControl));
  const result = $derived(
    snapshot.outcome && game?.result ? describeResult(game.result, notes) : undefined,
  );

  function clear() {
    selection = undefined;
    promotion = undefined;
  }
  function act(action: PlayAction) {
    sendAct(action);
    clear();
  }
  function pickHand(kind: string) {
    const piece = handOrder.find((item) => item === kind);
    if (!piece) return;
    if (selection && "piece" in selection && selection.piece === piece) clear();
    else selection = { piece };
  }
  function onSquare(display: Position) {
    if (!playable) return;
    const position = rotate(display, viewer);
    const actions = legal.filter(({ to }) => sameSquare(to, position));
    if (actions.length > 1) {
      promotion = actions;
      return;
    }
    if (actions[0]) {
      act(actions[0]);
      return;
    }
    const piece = board[position.y]?.[position.x];
    if (
      piece &&
      piece.side === ownSide &&
      !(selection && "from" in selection && sameSquare(selection.from, position))
    ) {
      selection = { from: position };
    } else clear();
  }
  function squareLabel(display: Position) {
    const { x, y } = rotate(display, viewer);
    const piece = board[y]?.[x];
    const base = `${String.fromCharCode(65 + x)}${y + 1}`;
    return piece ? `${base} ${pieceNames[piece.kind]}` : base;
  }
  $effect.pre(() => {
    // 局面の更新や切断に合わせて選択を解く。
    void selectionEpoch;
    clear();
  });
</script>

{#snippet boardView()}
  <Board
    {pieces}
    {marks}
    lastMove={game?.lastMove ? rotate(game.lastMove.action.to, viewer) : undefined}
    selected={playable && selection && "from" in selection
      ? rotate(selection.from, viewer)
      : undefined}
    label={squareLabel}
    onSquare={playable ? onSquare : undefined}
  />
{/snippet}
{#snippet stand(angle: number)}
  {@const side = angle === 0 ? viewer : viewer === "south" ? "north" : "south"}
  <HandStand
    {angle}
    slots={handOrder.map((kind) => ({
      kind,
      name: pieceNames[kind],
      count: game?.hands[side][kind] ?? 0,
    }))}
    selected={angle === 0 && playable && selection && "piece" in selection
      ? selection.piece
      : undefined}
    pick={angle === 0 && playable ? pickHand : undefined}
  />
{/snippet}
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

{@render children({
  header: { title: shape.title, icon: shape.icon, subtitle: labels.subtitle, chips: labels.chips },
  waiting: {
    subtitle: labels.waitingSubtitle,
    note: "先手・後手は始めるときに抽選で決まります。",
    ready: "ホストが始めると、先手・後手を決めて対局が始まります",
    startingTime: timeControl.mainMs,
  },
  seats: { order, notes, clock: game?.clock },
  seatCount: snapshot.seatCount,
  cpuOptions,
  board: { render: boardView, panel: stand, layoutClass: shape.layoutClass, overlay },
  result,
  play: { allowResign, detail },
} satisfies GameView)}
