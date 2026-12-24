<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { recoverImages, retryFailedImages, type ImageTrouble } from "#lib/images/recovery.ts";
  import { avatarImage } from "#lib/profile/avatars.ts";
  // oxlint-disable-next-line import/no-unassigned-import -- 帯の高さの値を読み込む。
  import "./layout.css";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import PlayerMenu from "#lib/players/PlayerMenu.svelte";
  import { ratingSystem } from "#lib/rating/open-games.ts";
  import PlayerCard from "@tetraboard/ui/PlayerCard";
  import { stillPremiumRings } from "@tetraboard/ui/premium-ring";
  import { onMount, tick, type Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { boardLayer } from "./board-layer";
  import type { GameView } from "./game-view";
  import {
    chairName,
    cpuLabel,
    formatTime,
    lowTime,
    remainingTime,
    seatAt,
    seatPositions,
    type Chair,
  } from "./presentation";

  let {
    view,
    chairs,
    snapshot,
    serverTime,
    lobby,
    status,
    inert = false,
    playerLinks,
    roomId,
  }: {
    view: GameView;
    chairs: readonly Chair[];
    snapshot?: RoomSnapshot;
    serverTime: number;
    lobby?: Snippet;
    status: Snippet;
    inert?: boolean;
    playerLinks?: "same-tab" | "new-tab";
    roomId?: string;
  } = $props();
  const { seats, board, cpuOptions } = $derived(view);
  const { render, panel, layoutClass } = $derived(board);
  const waiting = $derived(snapshot?.status === "waiting");
  const twoSeats = $derived(view.seatCount === 2);
  const desktop = new MediaQuery("min-width: 1024px");
  const ratingGame = $derived(
    roomId !== undefined &&
      snapshot &&
      !snapshot.rated &&
      !snapshot.tournament &&
      ratingSystem(snapshot.gameId)
      ? snapshot.gameId
      : undefined,
  );
  /*
   * 焦点と読み上げの順は DOM の順で決まるので、札・駒台・盤・待合せの板は見た目の順（グリッドの上の行から、
   * 同じ行では左から）で DOM に置く。置く場所は CSS の grid-area が決めるので、この順は見た目を変えない。
   * スマホ（札が盤の上下に 2 段）と PC（盤の四辺）では見た目の順が違い、CSS の order やグリッドの配置では
   * 焦点の順を変えられない（reading-flow は WebKit にない）ので、幅 1024px で順を切り替える。
   * サーバーは幅を知らないので、hydration とそろえるため、取り付けるまではスマホの順にする。
   * グリッドの領域（CSS）を変えるときは、下の順の配列もそろえる。
   */
  type Side = "top" | "right" | "left" | "bottom";
  type Slot = `${Side}-card` | `${Side}-stand` | "board";
  const sideOf = (slot: Exclude<Slot, "board">) => slot.split("-")[0] as Side;
  /** 辺ごとの札の場所の番号。上の席は、2 席では席 1、4 席では席 2。 */
  const position = $derived(seatPositions(view.seatCount));
  const standAngle = { top: 180, right: 270, left: 90, bottom: 0 } as const;
  const mobileOrder: readonly Slot[] = [
    "left-card",
    "top-card",
    "left-stand",
    "top-stand",
    "board",
    "bottom-stand",
    "right-stand",
    "bottom-card",
    "right-card",
  ];
  const desktopOrder: readonly Slot[] = [
    "top-card",
    "top-stand",
    "left-stand",
    "left-card",
    "board",
    "right-card",
    "right-stand",
    "bottom-stand",
    "bottom-card",
  ];
  const twoSeatOrder: readonly Slot[] = [
    "top-card",
    "top-stand",
    "board",
    "bottom-stand",
    "bottom-card",
  ];
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  // 盤のある画面（ルーム、練習、棋譜の再生）では、金の枠を動かさない（ADR 0161）。
  onMount(stillPremiumRings);
  /** 席の数で使わない場所を除く。 */
  const used = (slot: Slot) => slot === "board" || view.seatCount > position[sideOf(slot)];
  const slots = $derived(
    (twoSeats ? twoSeatOrder : mounted && desktop.current ? desktopOrder : mobileOrder).filter(
      used,
    ),
  );
  /*
   * 順を切り替えると、ブラウザは動かした要素の中の焦点を外す。幅 1024px をまたいだときに、駒台の駒や
   * 札のメニューのボタンから焦点が外れないよう、切り替えの前の焦点を控え、どこにも焦点がなければ戻す。
   */
  $effect.pre(() => {
    void slots;
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || focused === document.body) return;
    void tick().then(() => {
      const current = document.activeElement;
      if (focused.isConnected && (current === null || current === document.body)) {
        focused.focus({ preventScroll: true });
      }
    });
  });
  const standLabel = (side: Side) => {
    const chair = chairs[seatAt(seats.order, position[side])];
    return chair ? `${chairName(chair)}の駒台` : undefined;
  };
  let imageTrouble = $state<ImageTrouble>("none");
  // 盤の絵は盤の svg の直下にあり、駒の絵は駒ごとの svg の中にある。盤の絵が読めなくても、盤の色の上で指せる（ADR 0218）。
  const recoverStageImages = recoverImages({
    onChange: (trouble) => (imageTrouble = trouble),
    optional: (image) => image.matches("[data-room-board] > svg > image"),
  });
</script>

{#snippet card(position: number)}
  {@const seat = seatAt(seats.order, position)}
  {@const chair = chairs[seat]}
  {@const ms = seats.clock
    ? remainingTime(seats.clock, seat, serverTime)
    : waiting
      ? view.waiting.startingTime
      : undefined}
  {@const note = seats.notes[seat]}
  {@const menuSide = position === 0 || (position === 3 && !desktop.current) ? "above" : "below"}
  {@const rating = snapshot?.rated?.seats[seat]}
  {#snippet badge()}{@render seats.badge?.(seat)}{/snippet}
  <PlayerCard
    premium={(chair?.kind === "self" || chair?.kind === "other") && chair.premium}
    calm={snapshot?.status === "playing"}
    {...avatarImage(chair?.kind === "self" || chair?.kind === "other" ? chair.avatar : undefined)}
    name={chair && chairName(chair)}
    cpu={chair?.kind === "cpu" ? (cpuLabel(cpuOptions, chair.level) ?? true) : undefined}
    elimination={note?.kind === "out" ? note.label : undefined}
    note={note?.kind === "info" ? note.label : undefined}
    noteSpoken={note?.kind === "info" ? note.spoken : undefined}
    badge={snapshot && !waiting && seats.badge ? badge : undefined}
    clock={chair?.kind === "empty" || ms === undefined ? undefined : formatTime(ms)}
    low={seats.clock ? lowTime(seats.clock, seat, serverTime) : waiting && view.waiting.startingLow}
    ready={waiting && snapshot?.readySeats.includes(seat)}
    turn={!!snapshot?.pendingSeats.includes(seat)}
    host={chair?.kind === "self" || chair?.kind === "other" ? chair.host : false}
    champion={(chair?.kind === "self" || chair?.kind === "other") && chair.champion}
    mine={chair?.kind === "self" && waiting}
    empty={chair?.kind === "empty"}
    connection={chair?.kind === "self" || chair?.kind === "other"
      ? chair.connected === undefined
        ? undefined
        : chair.connected
          ? "online"
          : "offline"
      : undefined}
  />
  {#if playerLinks && roomId !== undefined && snapshot?.rated && chair?.kind === "cpu"}
    <PlayerMenu
      name={chairName(chair)}
      cpu="レート戦の CPU"
      {rating}
      disabled={inert}
      newTab={false}
      side={menuSide}
    />
  {:else if playerLinks && chair?.kind === "other" && chair.accountId && !chair.deleted && !chair.recordOnly}
    {@const ratingUrl = ratingGame
      ? `/api/players/${encodeURIComponent(chair.accountId)}/rating?game=${encodeURIComponent(ratingGame)}`
      : undefined}
    {#key JSON.stringify([roomId, chair.accountId, ratingUrl])}
      <PlayerMenu
        accountId={chair.accountId}
        name={chair.name}
        avatar={chair.avatar}
        premium={chair.premium}
        handle={chair.handle}
        message={chair.message}
        {rating}
        {ratingUrl}
        disabled={inert}
        newTab={playerLinks === "new-tab"}
        side={menuSide}
      />
    {/key}
  {/if}
{/snippet}

<main
  {@attach recoverStageImages}
  {inert}
  class={layoutClass}
  class:two-seats={twoSeats}
  class:no-panel={!panel}
>
  <div class="stage" class:loading={!render}>
    {#each slots as slot (slot)}
      {#if slot === "board"}
        <div
          class="board"
          class:waiting
          class:placeholder={!render}
          data-room-board={!render ? "" : undefined}
          inert={imageTrouble !== "none"}
          {@attach boardLayer}
        >
          {@render render?.()}
        </div>
        {#if lobby}<div class="lobby">{@render lobby()}</div>{/if}
        {#if imageTrouble !== "none"}
          <div class="image-trouble" role="status">
            <div class="image-notice">
              {#if imageTrouble === "loading"}
                駒の絵を読み込んでいます
              {:else}
                <span>駒の絵を読み込めませんでした</span>
                <Button size="small" onclick={retryFailedImages}>もう一度読み込む</Button>
              {/if}
            </div>
          </div>
        {/if}
      {:else if slot.endsWith("-card")}
        <div class={slot} data-room-card>{@render card(position[sideOf(slot)])}</div>
      {:else if panel}
        <div class={slot} data-room-panel role="group" aria-label={standLabel(sideOf(slot))}>
          {@render panel(standAngle[sideOf(slot)])}
        </div>
      {/if}
    {/each}
    {@render status()}
  </div>
</main>

<style>
  main {
    --grid-size: 40px;
    /*
     * 駒台の太さは「盤 × --room-stand-ratio ＋ --room-stand-base」以上、長さは
     * --room-stand-length にする（ADR 0020）。ゲームが自分のクラスで決める。
     * ここの既定は、ゲームが分かる前（読み込み中）に使う。読み込みの前後で盤が動かないよう、
     * 今あるゲーム（四人将棋）と同じ値にしている。
     */
    --stand-ratio: var(--room-stand-ratio, calc(0.88 / 9.44));
    --stand-base: var(--room-stand-base, 6px);
    --stand-length: var(--room-stand-length, calc(var(--board-size) * 4 / 9.44 + 14px));
    --wait-height: 350px;
    --wait-width: 350px;
  }
  main {
    position: relative;
    background-image:
      linear-gradient(var(--c-grid) var(--bw), transparent var(--bw)),
      linear-gradient(90deg, var(--c-grid) var(--bw), transparent var(--bw));
    background-size: var(--grid-size) var(--grid-size);
    background-position-y: calc(-1 * var(--top-height));
  }
  .stage {
    position: relative;
    display: grid;
  }
  [data-room-card] {
    position: relative;
  }
  [data-room-card]:has(:global(button[aria-expanded="true"])) {
    z-index: 3;
  }
  .board {
    width: var(--board-size);
    height: var(--board-size);
  }
  .image-trouble {
    z-index: 2;
    display: grid;
    place-items: center;
    width: var(--board-size);
    height: var(--board-size);
    padding: var(--s2);
    overflow: auto;
    border-radius: var(--r-panel);
    background: color-mix(in srgb, var(--c-surface) 48%, transparent);
  }
  .image-notice {
    display: grid;
    justify-items: center;
    gap: var(--s2);
    padding: var(--s3);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-overlay);
    font-size: var(--fs-small);
    text-align: center;
  }
  .board.placeholder {
    border-radius: var(--r-panel);
    background: var(--c-border);
  }
  .board.waiting {
    opacity: 0.9;
  }
  /*
   * 駒台の駒は、ゲームが渡した順に、手前の側から詰めて並べる（ADR 0020）。
   * 対面側（PC の上、スマホの上の段）の横の駒台は、持ち主から見た順になるよう右から並べる。
   * 縦の駒台（PC の左右）は、書字方向によらず上から並ぶ。
   */
  .top-stand,
  .right-stand {
    direction: rtl;
  }
  .loading :is(.top-stand, .right-stand, .left-stand, .bottom-stand) {
    border-radius: var(--r-chip);
    background: var(--c-border);
  }
  .lobby {
    z-index: 1;
    width: var(--wait-width);
    height: min(var(--wait-height), 100%);
  }
  .two-seats .lobby {
    height: auto;
  }
  /*
   * PC: 盤の上下左右の各辺に、札と駒台を 1 組ずつすき間なく並べる（ADR 0020）。
   * 上下の段の高さ（左右では列の中の駒台の幅）は、札の高さと駒台の太さの大きいほう。
   * 駒台の長さはゲームが決め（--room-stand-length）、辺の残りより長くはしない。
   * 盤は、上下の段と下の帯を入れて 1 画面に収まる大きさと、左右の札の列と右の列を
   * 入れて収まる大きさの、小さいほうにする。駒台の太さは盤に比例するので、
   * 「段 ＝ 盤 × 比 ＋ 決まった分」を入れた式を解いた大きさも比べる。
   */
  @media (min-width: 1024px) {
    main {
      --pad: var(--s3);
      --gap: var(--s2);
      --side: var(--card-width);
      --board-column: 2;
      --side-columns: 2 * (var(--side) + var(--gap));
      --status-h: var(--room-status-desktop);
      --board-by-height: calc(
        100dvh - var(--top-height) - 2 * var(--pad) - 2 * (var(--card-height) + var(--gap)) -
          var(--status-h) - var(--gap)
      );
      --board-by-stand: calc(
        (
            100dvh - var(--top-height) - 2 * var(--pad) - 2 * (var(--stand-base) + var(--gap)) -
              var(--status-h) - var(--gap)
          ) /
          (1 + 2 * var(--stand-ratio))
      );
      --board-by-height-and-panel: min(var(--board-by-height), var(--board-by-stand));
      --board-by-width: calc(100vw - var(--side-width) - 2 * var(--pad) - var(--side-columns));
      --board-size: round(
        down,
        max(
          var(--room-board-min, 360px),
          min(var(--board-by-height-and-panel), var(--board-by-width), var(--room-board-max, 820px))
        ),
        1px
      );
      --row: max(var(--card-height), var(--board-size) * var(--stand-ratio) + var(--stand-base));
      --stand-across: min(var(--stand-length), var(--board-size) - var(--side) - var(--gap));
      --stand-down: min(var(--stand-length), var(--board-size) - var(--card-height) - var(--gap));
      height: calc(100dvh - var(--top-height));
      margin-right: var(--side-width);
      overflow: auto;
    }
    .stage {
      min-height: 100%;
      padding: var(--pad);
      grid-template-columns: var(--side) var(--board-size) var(--side);
      grid-template-rows: var(--row) var(--board-size) var(--row) var(--status-h);
      gap: var(--gap);
      justify-content: safe center;
      align-content: safe center;
    }
    .top-card,
    .right-card,
    .left-card,
    .bottom-card {
      width: var(--side);
      height: var(--card-height);
    }
    /* 札と駒台は盤の側にそろえ、駒台は札のすぐ隣に置く */
    .top-card {
      grid-area: 1 / var(--board-column);
      justify-self: start;
      align-self: end;
    }
    .top-stand {
      grid-area: 1 / var(--board-column);
      justify-self: start;
      margin-left: calc(var(--side) + var(--gap));
      width: var(--stand-across);
      height: var(--row);
    }
    .right-card {
      grid-area: 2 / 3;
      align-self: start;
    }
    .right-stand {
      grid-area: 2 / 3;
      align-self: start;
      margin-top: calc(var(--card-height) + var(--gap));
      width: var(--row);
      height: var(--stand-down);
    }
    .left-stand {
      grid-area: 2 / 1;
      align-self: end;
      justify-self: end;
      margin-bottom: calc(var(--card-height) + var(--gap));
      width: var(--row);
      height: var(--stand-down);
    }
    .left-card {
      grid-area: 2 / 1;
      align-self: end;
    }
    .board,
    .image-trouble {
      grid-area: 2 / var(--board-column);
    }
    .lobby {
      grid-area: 2 / var(--board-column);
      align-self: center;
      justify-self: center;
    }
    .bottom-stand {
      grid-area: 3 / var(--board-column);
      justify-self: end;
      margin-right: calc(var(--side) + var(--gap));
      width: var(--stand-across);
      height: var(--row);
    }
    .bottom-card {
      grid-area: 3 / var(--board-column);
      justify-self: end;
      align-self: start;
    }
    main.two-seats {
      --board-column: 1;
      --side-columns: 0px;
    }
    main.no-panel {
      --board-by-height-and-panel: var(--board-by-height);
      --row: var(--card-height);
    }
    .two-seats .stage {
      grid-template-columns: var(--board-size);
    }
    .stage > :global(.status) {
      grid-area: 4 / var(--board-column);
    }
    main.two-seats:not(.no-panel) {
      /* 札 2 段・駒台 2 段・状態の帯と、段の間 5 つを引いて盤の一辺を求める。 */
      --board-by-stack: calc(
        (
            100dvh - var(--top-height) - 2 * var(--pad) - 2 * var(--card-height) - 2 *
              var(--stand-base) - var(--status-h) - 5 * var(--gap)
          ) /
          (1 + 2 * var(--stand-ratio))
      );
      --board-size: round(down, max(0px, min(var(--board-by-stack), var(--board-by-width))), 1px);
      --row: calc(var(--board-size) * var(--stand-ratio) + var(--stand-base));
    }
    .two-seats:not(.no-panel) .stage {
      grid-template-rows:
        var(--card-height) var(--row) var(--board-size) var(--row)
        var(--card-height) var(--status-h);
    }
    .two-seats:not(.no-panel) :is(.top-stand, .bottom-stand) {
      width: var(--stand-length);
      margin-inline: 0;
    }
    .two-seats:not(.no-panel) .top-stand {
      grid-area: 2 / 1;
    }
    .two-seats:not(.no-panel) :is(.board, .lobby, .image-trouble) {
      grid-area: 3 / 1;
    }
    .two-seats:not(.no-panel) .bottom-stand {
      grid-area: 4 / 1;
    }
    .two-seats:not(.no-panel) .bottom-card {
      grid-area: 5 / 1;
    }
    .two-seats:not(.no-panel) .stage > :global(.status) {
      grid-area: 6 / 1;
    }
  }
  @media (min-width: 1024px) and (max-width: 1279px) {
    main {
      --side: 184px;
      --avatar-size: 40px;
      --seat-badge-size: 20px;
      --card-name: 14px;
      --card-clock: 22px;
      --turn-size: 18px;
    }
  }
  /*
   * スマホ: 盤は幅いっぱいにし、高さが足りないときは盤を縮めて、札・駒台・盤・下の帯を
   * 1 画面に収める。札と駒台は盤の幅を 2 等分した列に並べる。
   */
  @media (max-width: 1023px) {
    main {
      --pad: 6px;
      --gap: var(--s1);
      --card-h: 40px;
      --stand-min: 32px;
      --status-h: var(--room-status-mobile);
      --avatar-size: 30px;
      --seat-badge-size: 18px;
      --card-name: 12px;
      --card-clock: 17px;
      --turn-size: 16px;
      /* 駒台の段は「32px」と「盤 × 比 ＋ 決まった分」の大きいほう（ADR 0020） */
      --board-size: round(
        down,
        min(
          100vw - 2 * var(--pad),
          100dvh - var(--top-height) - var(--status-h) - 2 * (var(--card-h) + var(--stand-min)) -
            6 * var(--gap),
          (
              100dvh - var(--top-height) - var(--status-h) - 2 *
                (var(--card-h) + var(--stand-base)) - 6 * var(--gap)
            ) /
            (1 + 2 * var(--stand-ratio))
        ),
        1px
      );
      --stand-h: max(var(--stand-min), var(--board-size) * var(--stand-ratio) + var(--stand-base));
      min-height: calc(100dvh - var(--top-height));
      /* 盤が幅で決まって高さが余ったら、上下の帯の間で札と盤と駒台をまとめて中央に置く（ADR 0072、0099）。 */
      padding: var(--gap) var(--pad) calc(var(--status-h) + var(--gap));
      align-content: center;
    }
    main.two-seats:not(.no-panel) {
      /* 将棋は盤上の駒と駒台の駒の大きさをそろえる（ADR 0035）。 */
      --stand-h: calc(var(--board-size) * var(--stand-ratio) + var(--stand-base));
      --board-size: round(
        down,
        min(
          100vw - 2 * var(--pad),
          (
              100dvh - var(--top-height) - var(--status-h) - 2 *
                (var(--card-h) + var(--stand-base)) - 6 * var(--gap)
            ) /
            (1 + 2 * var(--stand-ratio))
        ),
        1px
      );
    }
    .stage {
      width: var(--board-size);
      margin-inline: auto;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-areas:
        "lc tc"
        "ls ts"
        "bd bd"
        "bs rs"
        "bc rc";
      gap: var(--gap);
    }
    .top-card,
    .right-card,
    .left-card,
    .bottom-card {
      height: var(--card-h);
    }
    .top-stand,
    .right-stand,
    .left-stand,
    .bottom-stand {
      height: var(--stand-h);
    }
    .top-card {
      grid-area: tc;
    }
    .right-card {
      grid-area: rc;
    }
    .top-stand {
      grid-area: ts;
    }
    .right-stand {
      direction: ltr;
      grid-area: rs;
    }
    .board,
    .image-trouble {
      grid-area: bd;
    }
    .left-stand {
      direction: rtl;
      grid-area: ls;
    }
    .bottom-stand {
      grid-area: bs;
    }
    .left-card {
      grid-area: lc;
    }
    .bottom-card {
      grid-area: bc;
    }
    /* 盤が板より小さくなることがあるので、板は舞台の真ん中に重ね、舞台の高さに収める */
    .lobby {
      position: absolute;
      top: 50%;
      left: 50%;
      width: min(100vw - 2 * var(--s3), var(--wait-width));
      transform: translate(-50%, -50%);
    }
    /*
     * 四人用の板は盤の上に収め、札にも駒台にもかけない（ADR 0057 の決定 3）。舞台は上下対称なので、
     * 舞台の真ん中は盤の真ん中になる。低い盤では、板の中身が自分の高さを見て詰める（container）。
     */
    main:not(.two-seats) .lobby {
      height: min(var(--wait-height), var(--board-size));
      container-type: size;
    }
    .stage > :global(.status) {
      position: fixed;
      z-index: 2;
      inset-inline: 0;
      bottom: 0;
      height: var(--status-h);
    }
    main.no-panel {
      --board-size: round(
        down,
        min(
          100vw - 2 * var(--pad),
          100dvh - var(--top-height) - var(--status-h) - 2 * var(--card-h) - 4 * var(--gap)
        ),
        1px
      );
    }
    .no-panel .stage {
      grid-template-areas:
        "lc tc"
        "bd bd"
        "bc rc";
    }
    .two-seats .stage {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "tc" "ts" "bd" "bs" "bc";
    }
    .two-seats .lobby {
      position: relative;
      grid-area: bd;
      place-self: center;
      inset: auto;
      transform: none;
    }
    .two-seats.no-panel .stage {
      grid-template-areas: "tc" "bd" "bc";
    }
  }
</style>
