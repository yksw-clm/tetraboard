<script lang="ts">
  import { startingLowTime, startingTime } from "#lib/room/presentation.ts";
  import { squareName } from "../shared/square";
  import type { HandPieceKind, PlayAction, Position, ShogiView, Side } from "@tetraboard/shogi";
  import { createInitialBoard } from "@tetraboard/shogi/board";
  import { defaultSettings, parseSettings } from "@tetraboard/shogi/settings";
  import Board from "@tetraboard/shogi-ui/Board";
  import HandStand from "@tetraboard/shogi-ui/HandStand";
  import PromotionDialog from "@tetraboard/shogi-ui/PromotionDialog";
  import DirectionBadge from "@tetraboard/ui/DirectionBadge";
  import type { GameView, GameViewProps } from "#lib/room/game-view.ts";
  import { timeControlLabels } from "../shared/presentation";
  import DeclarationDialog from "./DeclarationDialog.svelte";
  import {
    cpuOptions,
    describeResult,
    handOrder,
    orderSeats,
    pieceName,
    pieceNames,
    rotate,
    pieceAngle,
    sameSquare,
    seatNotes,
    shape,
  } from "./presentation";

  let { snapshot, ready, selectionEpoch, act: sendAct, children }: GameViewProps = $props();
  const preview = createInitialBoard().board;
  let selection = $state<{ from: Position } | { piece: HandPieceKind }>();
  let promotion = $state<readonly PlayAction[]>();
  let declaring = $state(false);

  const waiting = $derived(snapshot.status === "waiting");
  const playing = $derived(snapshot.status === "playing");
  const game = $derived(waiting ? null : (snapshot.game as ShogiView | null));
  const ownSeat = $derived(snapshot.yourSeat ?? null);
  const ownSide = $derived(ownSeat === null ? undefined : game?.sides?.[ownSeat]);
  const viewer: Side = $derived(ownSide ?? "south");
  const order = $derived(orderSeats(game?.sides ?? null, ownSeat));
  const notes = $derived(seatNotes(game));
  const allowResign = $derived(playing && ownSide !== undefined && game?.turn === ownSide);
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
                variant:
                  piece.kind === "king" && piece.side === "south" ? ("jewel" as const) : undefined,
                angle: pieceAngle(piece.side, viewer),
              },
            ]
          : [],
      ),
    ),
  );
  const check = $derived.by(() => {
    if (!game) return undefined;
    for (const [y, row] of game.board.entries()) {
      const x = row.findIndex((piece) => piece?.kind === "king" && game.checks[piece.side]);
      if (x !== -1) return rotate({ x, y }, viewer);
    }
    return undefined;
  });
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
      ? `自分の番です。${pieceName(selectedPiece, ownSide)}の動ける先を出しています`
      : allowResign && ownSide && game?.checks[ownSide]
        ? "王手されています。自分の番です"
        : undefined,
  );
  const timeControl = $derived(
    parseSettings(snapshot.settings)?.timeControl ??
      game?.clock.timeControl ??
      defaultSettings.timeControl,
  );
  const labels = $derived(timeControlLabels(null, timeControl));
  const result = $derived(snapshot.outcome && game ? describeResult(game, notes) : undefined);
  const declaration = $derived(
    allowResign && game?.declaration?.kingInZone ? game.declaration : null,
  );
  const actions = $derived.by(() => {
    const buttons: NonNullable<GameView["play"]["actions"]>[number][] = [];
    if (!playing || !game || ownSide === undefined) return buttons;
    if (game.impasseAvailable) {
      const proposed = game.drawProposals.includes(ownSide);
      buttons.push({
        label: proposed
          ? "提案を取り消す"
          : game.drawProposals.length
            ? "持将棋に同意"
            : "持将棋を提案",
        onclick: () => sendAct({ type: "draw", proposed: !proposed }),
      });
    }
    if (declaration) buttons.push({ label: "入玉宣言", onclick: () => (declaring = true) });
    return buttons;
  });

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
    const moves = legal.filter(({ to }) => sameSquare(to, position));
    if (moves.length > 1) {
      promotion = moves;
      return;
    }
    if (moves[0]) {
      act(moves[0]);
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
    const base = squareName({ x, y });
    if (!piece) return base;
    const side = piece.side === "south" ? "先手" : "後手";
    return `${base} ${side}の${pieceName(piece.kind, piece.side)}`;
  }
  $effect.pre(() => {
    // 局面の更新や切断に合わせて選択を解く。
    void selectionEpoch;
    clear();
    declaring = false;
  });
</script>

{#snippet boardView()}
  <Board
    {pieces}
    {marks}
    {check}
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
{#snippet badge(seat: number)}
  {@const side = game?.sides?.[seat]}
  {#if side}<DirectionBadge direction={side === "south" ? "先" : "後"} />{/if}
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
  {:else if declaring && declaration}
    <DeclarationDialog
      {ready}
      count={declaration.count}
      points={declaration.points}
      close={() => (declaring = false)}
      confirm={() => {
        declaring = false;
        sendAct({ type: "declare" });
      }}
    />
  {/if}
{/snippet}

{@render children({
  header: { title: shape.title, icon: shape.icon, subtitle: labels.subtitle, chips: labels.chips },
  waiting: {
    settings: labels.waitingSettings,
    subtitle: labels.waitingSubtitle,
    note: "先手・後手は始めるときに抽選で決まります。",
    ready: "全員が準備完了になると、先手・後手を決めて対局が始まります",
    startingTime: startingTime(timeControl),
    startingLow: startingLowTime(timeControl),
  },
  seats: { order, notes, badge, clock: game?.clock },
  seatCount: snapshot.seatCount,
  moves: game?.moveNumber ?? null,
  cpuOptions,
  board: { render: boardView, panel: stand, layoutClass: shape.layoutClass, overlay },
  result,
  play: { allowResign, detail, actions },
} satisfies GameView)}
