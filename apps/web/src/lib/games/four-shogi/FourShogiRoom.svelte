<script lang="ts">
  import { untrack } from "svelte";
  import type { TacticAnnouncement } from "#lib/tactics/room-notices.ts";
  import { startingLowTime, startingTime } from "#lib/room/presentation.ts";
  import { squareName } from "../shared/square";
  import * as rules from "@tetraboard/four-shogi/settings";
  import type { FourShogiView, Position, Side } from "@tetraboard/four-shogi";
  import Board from "@tetraboard/shogi-ui/Board";
  import HandStand from "@tetraboard/shogi-ui/HandStand";
  import PromotionDialog from "@tetraboard/shogi-ui/PromotionDialog";
  import DirectionBadge from "@tetraboard/ui/DirectionBadge";
  import { waitingNote } from "../shared/mode";
  import { resolveMatchSettings, timeControlLabels } from "../shared/presentation";
  import {
    sameGuideSquare,
    type GameView,
    type GameViewProps,
    type SeatNote,
  } from "#lib/room/game-view.ts";
  import {
    shape,
    cpuOptions,
    describeResult,
    eliminationCopy,
    directions,
    orderSeats,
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

  let {
    snapshot,
    ready,
    selectionEpoch,
    connectionEpoch,
    act: sendAct,
    children,
    guide,
  }: GameViewProps = $props();
  // 駒台の駒の並び順（ADR 0020）。持っていない種類は詰め、向きはルームの枠が駒台の位置で決める。
  const handOrder = ["pawn", "silver", "gold", "rook"] as const;
  let selection = $state<Selection>();
  let promotion = $state<readonly Play[]>();
  const game = $derived(snapshot.game as FourShogiView | null);
  let seat = $derived(snapshot.yourSeat ?? null);
  let ownSide = $derived(seat === null ? undefined : game?.sides?.[seat]);
  let viewer: Side = $derived(ownSide ?? "south");
  const seatOrder = $derived(orderSeats(game?.sides ?? null, seat));
  const notes: readonly (SeatNote | undefined)[] = $derived(
    game?.sides?.map((side) => {
      const entry = game?.eliminations.find((item) => item.side === side);
      if (entry)
        return { kind: "out", ...eliminationCopy[entry.reason], rank: entry.rank ?? undefined };
      if (snapshot.status === "playing" && game.drawProposals.includes(side))
        return { kind: "info", label: "引分", spoken: "引分を提案中" };
      return undefined;
    }) ?? [],
  );
  let allowResign = $derived(ownSide !== undefined && seat !== null && notes[seat]?.kind !== "out");
  const drawActions = $derived.by((): NonNullable<GameView["play"]["actions"]> => {
    if (
      snapshot.status !== "playing" ||
      !game ||
      !allowResign ||
      snapshot.rated !== null ||
      snapshot.tournament !== null ||
      snapshot.seats.some(
        (occupant, index) => occupant?.kind === "cpu" && notes[index]?.kind !== "out",
      )
    )
      return [];

    const proposed = seat !== null && notes[seat]?.kind === "info";
    return [
      {
        label: proposed
          ? "提案を取り消す"
          : notes.some((note) => note?.kind === "info")
            ? "引分に同意"
            : "引分を提案",
        disabled: game.turn !== ownSide,
        onclick: () => sendAct({ type: "draw", proposed: !proposed }),
      },
    ];
  });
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
  const guideSelected = $derived(
    !!selection && "from" in selection && sameGuideSquare(selection.from, guide?.from),
  );
  const hints = $derived(
    (guideSelected ? (guide?.selectedHints ?? guide?.hints) : guide?.hints)?.map((square) =>
      rotate(square, viewer),
    ),
  );
  let detail = $derived.by(() => {
    if (!selection) return undefined;
    const piece =
      "piece" in selection
        ? selection.piece
        : game?.board[selection.from.y]?.[selection.from.x]?.kind;
    return piece ? `自分の番です。${pieceNames[piece]}の動ける先を出しています` : undefined;
  });
  let result = $derived(
    game && snapshot.outcome ? describeResult(snapshot.outcome, game.sides) : undefined,
  );
  const settings = $derived(
    resolveMatchSettings(snapshot.settings, rules, snapshot.status === "waiting" ? null : game),
  );
  const roomNotices = $derived(connectionEpoch !== undefined);
  const singles = $derived(settings.mode === "singles");
  let announcement = $state<TacticAnnouncement>();
  type Tracker = ReturnType<(typeof import("#lib/tactics/room-notices.ts"))["trackTacticNotices"]>;
  let tracker = $state.raw<Tracker>();
  let pending: Parameters<Tracker["update"]>[] | undefined;
  let NoticeBoard = $state<(typeof import("#lib/tactics/room-notices.ts"))["TacticNotice"]>();

  // 練習と棋譜の初回 JS に、戦法の表と通知を含めない。
  $effect(() => {
    if (!roomNotices || !singles) return;
    let active = true;
    pending = [];
    void import("#lib/tactics/room-notices.ts")
      .then((module) => {
        if (!active) return;
        NoticeBoard = module.TacticNotice;
        const loaded = module.trackTacticNotices((value) => (announcement = value));
        for (const frame of pending ?? []) loaded.update(...frame);
        pending = undefined;
        tracker = loaded;
      })
      .catch(() => {
        if (active) pending = undefined;
      });
    return () => {
      active = false;
      pending = undefined;
      untrack(() => tracker?.clear());
      tracker = undefined;
    };
  });

  $effect(() => {
    const epoch = connectionEpoch;
    if (epoch === undefined || !singles) return;
    const frame = [snapshot, game, ready, epoch] as const;
    if (tracker) tracker.update(...frame);
    else pending?.push([...frame]);
  });

  const notice = $derived(announcement && { ...announcement, visual: noticeVisual });
  const labels = $derived(timeControlLabels(settings.mode, settings.timeControl));
  const threePlayerAttackAllowed = $derived(
    settings.mode === "singles" && settings.threePlayerAttackProhibited === false,
  );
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
    guide?.onSelect(guideSelected);
  }
  function squareLabel(display: Position) {
    const { x, y } = unrotate(display, viewer);
    const piece = game?.board[y]?.[x];
    const base = squareName({ x, y });
    const blocked = marks.find((mark) => sameSquare(mark, display))?.forbidden;
    // 脱落した陣営の王は文字のない裏王として残る。棋譜の表記は変えず、読み上げだけ分ける。
    const name =
      piece?.kind === "king" && game?.eliminations.some(({ side }) => side === piece.side)
        ? "裏王"
        : piece && pieceNames[piece.kind];
    return `${base}${piece ? ` ${directions[piece.side]}${name}` : ""}${blocked ? " 禁止手" : ""}`;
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
    {hints}
    lastMove={game?.lastMove ? rotate(game.lastMove.action.to, viewer) : undefined}
    selected={selection && "from" in selection ? rotate(selection.from, viewer) : undefined}
    label={squareLabel}
    onSquare={playable ? onSquare : undefined}
  />
{/snippet}
{#snippet stand(angle: number)}
  {@const position = angle / 90}
  {@const playerSide = sides[(sides.indexOf(viewer) + position) % 4]!}
  {@const hand = game?.discardedHands?.[playerSide] ?? game?.hands[playerSide]}
  <HandStand
    {angle}
    eliminated={game?.eliminations.some(({ side }) => side === playerSide)}
    slots={handOrder.map((kind) => ({
      kind,
      name: pieceNames[kind]!,
      count: hand?.[kind] ?? 0,
    }))}
    selected={position === 0 && selection && "piece" in selection ? selection.piece : undefined}
    pick={position === 0 && playable
      ? (piece) => {
          selection =
            selection && "piece" in selection && selection.piece === piece ? undefined : { piece };
          guide?.onSelect(false);
        }
      : undefined}
  />
{/snippet}
{#snippet badge(seat: number)}
  {@const playerSide = game?.sides?.[seat]}
  {#if playerSide}<DirectionBadge direction={directions[playerSide]} />{/if}
{/snippet}
{#snippet noticeVisual()}
  {#if NoticeBoard && announcement}
    <NoticeBoard tactic={announcement.tactic} />
  {/if}
{/snippet}
{@render children({
  notice,
  header: {
    title: shape.title,
    icon: shape.icon,
    subtitle: labels.subtitle,
    subtitlePrefix: threePlayerAttackAllowed ? "三人攻撃あり" : undefined,
    chips: threePlayerAttackAllowed ? [...labels.chips, "三人攻撃あり"] : labels.chips,
  },
  waiting: {
    // 三人攻撃禁止は、ヘッダーと同じく外したときだけ出す（ADR 0196 の決定 6）。
    settings: threePlayerAttackAllowed
      ? [...labels.waitingSettings, { key: "threePlayerAttack", label: "三人攻撃あり" }]
      : labels.waitingSettings,
    subtitle: labels.waitingSubtitle,
    note: waitingNote(settings.mode, "方角（南・西・北・東）"),
    ready: "全員が準備完了になると、方角を決めて対局が始まります",
    startingTime: startingTime(settings.timeControl),
    startingLow: startingLowTime(settings.timeControl),
  },
  seats: { order: seatOrder, notes, badge, clock: game?.clock },
  seatCount: snapshot.seatCount,
  moves: game?.moveNumber ?? null,
  cpuOptions,
  board: { render: board, panel: stand, layoutClass: shape.layoutClass, overlay },
  result,
  play: { allowResign, detail, actions: drawActions },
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
