<script lang="ts">
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import PlayerCard from "@tetraboard/ui/PlayerCard";
  import Tabs from "@tetraboard/ui/Tabs";
  import WaitingPanel from "./WaitingPanel.svelte";
  import ResultSheet from "./ResultSheet.svelte";
  import type { GameView } from "./game-view";
  import type { RoomCommand } from "./connection";
  import {
    chairName,
    cpuLabel,
    formatTime,
    readSeats,
    matchName,
    remainingTime,
  } from "./presentation";

  let {
    roomId,
    view,
    snapshot,
    ready,
    serverTime,
    error,
    home,
    join,
    send,
  }: {
    roomId: string;
    view: GameView;
    snapshot?: RoomSnapshot;
    ready: boolean;
    serverTime: number;
    error: string;
    home: () => void;
    join: (seat: number) => void;
    send: (command: RoomCommand) => void;
  } = $props();
  const {
    title,
    subtitle,
    headerChips,
    eliminations,
    waitingSubtitle,
    waitingNote,
    startingTime,
    directions,
    seatOrder,
    clock,
    cpuOptions,
    board,
    stand,
    result,
    allowResign,
    detail,
    waitingReady,
    seatCount,
    iconColors,
    layoutClass,
    overlay,
  } = $derived(view);
  const chairs = $derived(snapshot ? readSeats(snapshot) : []);
  const ownSeat = $derived(snapshot?.yourSeat ?? null);
  const ownChair = $derived(ownSeat === null ? undefined : chairs[ownSeat]);
  const host = $derived(ownChair?.kind === "self" && ownChair.host);
  const allSeated = $derived(
    seatCount > 0 && chairs.length === seatCount && chairs.every((chair) => chair.kind !== "empty"),
  );
  const waiting = $derived(snapshot?.status === "waiting");
  const finished = $derived(snapshot?.status === "finished");
  const myTurn = $derived(ownSeat !== null && !!snapshot?.pendingSeats.includes(ownSeat));
  const ownElimination = $derived(ownSeat === null ? undefined : eliminations[ownSeat]);
  const currentSeat = $derived(snapshot?.pendingSeats[0]);
  const currentChair = $derived(currentSeat === undefined ? undefined : chairs[currentSeat]);
  let resign = $state(false);
  let hideResult = $state(false);
  let copied = $state(false);
  let copyError = $state(false);
  let status = $derived(
    error ||
      (copyError
        ? "URL をコピーできませんでした。"
        : !ready
          ? snapshot
            ? "再接続中"
            : ""
          : finished
            ? "対局終了"
            : waiting
              ? allSeated
                ? waitingReady
                : "空き席に友達か CPU が入ると、ホストが始められます"
              : ownElimination
                ? `${ownElimination.message}。ほかの人の対局は続いています`
                : myTurn
                  ? detail || "あなたの番です"
                  : currentChair
                    ? `${matchName(currentChair, cpuOptions)}さんの番です`
                    : ""),
  );
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      copied = true;
      copyError = false;
    } catch {
      copyError = true;
    }
  }
</script>

{#snippet card(position: number)}
  {@const seat = seatOrder[position] ?? position}
  {@const chair = chairs[seat]}
  {@const ms = clock ? remainingTime(clock, seat, serverTime) : waiting ? startingTime : undefined}
  <PlayerCard
    name={chair && chairName(chair)}
    cpu={chair?.kind === "cpu" ? cpuLabel(cpuOptions, chair.level) : undefined}
    elimination={eliminations[seat]?.label}
    direction={waiting ? undefined : directions[seat]}
    clock={chair?.kind === "empty" || ms === undefined ? undefined : formatTime(ms)}
    low={ms !== undefined && ms <= 30000}
    turn={!!snapshot?.pendingSeats.includes(seat)}
    host={chair?.kind === "self" || chair?.kind === "other" ? chair.host : false}
    mine={chair?.kind === "self" && waiting}
    empty={chair?.kind === "empty"}
  />
{/snippet}
{#snippet exitIcon()}
  <svg class="header-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 5h6v14h-6M14 12H4m0 0 4-4m-4 4 4 4" />
  </svg>
{/snippet}
<header class={layoutClass}>
  <div class="desktop exit">
    <Button onclick={home}>{@render exitIcon()}退室</Button>
  </div>
  <div class="mobile">
    <Button variant="ghost" size="icon" aria-label="トップへ" onclick={home}>
      {@render exitIcon()}
    </Button>
  </div>
  <span class="desktop divider" aria-hidden="true"></span>
  <span
    class="icon"
    aria-hidden="true"
    style:--icon-light={iconColors?.[0]}
    style:--icon-dark={iconColors?.[1]}
    style:--icon-cell={iconColors?.[2]}
  >
    <i></i><i></i><i></i><i></i>
  </span>
  <div class="heading">
    <h1>{title}</h1>
    <span class="mobile">{waiting ? `ルーム ${roomId}・${waitingSubtitle}` : subtitle}</span>
  </div>
  {#each headerChips as chip (chip)}
    <span class="desktop header-chip">{chip}</span>
  {/each}
  <span class="desktop room-number">ルーム {roomId}</span>
  <div class="desktop"><Button onclick={copy}>{copied ? "コピーしました" : "共有"}</Button></div>
  <div class="mobile">
    <Button
      variant="ghost"
      size="icon"
      aria-label={copied ? "URL をコピーしました" : "共有"}
      onclick={copy}
    >
      <svg class="header-icon" viewBox="0 0 24 24" aria-hidden="true">
        {#if copied}<path d="m5 12 4 4L19 6" />
        {:else}<path d="M6 11v9h12v-9M12 16V3m0 0-4 4m4-4 4 4" />{/if}
      </svg>
    </Button>
  </div>
</header>
<main class={layoutClass} class:waiting>
  <div class="stage" class:loading={!board}>
    {#if seatCount > 2}<div class="top-card" data-room-card>{@render card(2)}</div>{/if}
    {#if seatCount > 3}<div class="right-card" data-room-card>{@render card(3)}</div>{/if}
    {#if seatCount > 2}<div class="top-stand">{@render stand?.(2)}</div>{/if}
    {#if seatCount > 3}<div class="right-stand">{@render stand?.(3)}</div>{/if}
    <div
      class="board"
      class:waiting
      class:placeholder={!board}
      data-room-board={!board ? "" : undefined}
    >
      {@render board?.()}
    </div>
    {#if seatCount > 1}<div class="left-stand">{@render stand?.(1)}</div>{/if}
    {#if seatCount > 0}<div class="bottom-stand">{@render stand?.(0)}</div>{/if}
    {#if seatCount > 1}<div class="left-card" data-room-card>{@render card(1)}</div>{/if}
    {#if seatCount > 0}<div class="bottom-card" data-room-card>{@render card(0)}</div>{/if}
    {#if waiting}
      <div class="lobby">
        <WaitingPanel
          {chairs}
          note={waitingNote}
          options={cpuOptions}
          {host}
          seated={ownSeat !== null}
          {ready}
          {join}
          {send}
        />
      </div>
    {/if}
    <div class="status" class:waiting>
      <span role="status">{status}</span>
      {#if waiting && host}
        <Button
          variant="primary"
          disabled={!ready || !allSeated}
          onclick={() => send({ type: "start" })}
        >
          対局を始める
        </Button>
      {:else if finished && hideResult && result}
        <Button onclick={() => (hideResult = false)}>結果を見る</Button>
      {:else if snapshot?.status === "playing" && allowResign}
        <Button variant="danger" disabled={!ready || !myTurn} onclick={() => (resign = true)}>
          投了
        </Button>
      {/if}
    </div>
  </div>
</main>
{#snippet preparing(name: string)}
  <p class="preparing">{name}は準備中です</p>
{/snippet}
<aside>
  <Tabs
    label="ルームの情報"
    tabs={[
      { label: "チャット", panel: chatPanel },
      { label: "棋譜", panel: recordPanel },
      { label: "ルーム", panel: roomPanel },
    ]}
  />
</aside>
{#snippet chatPanel()}{@render preparing("チャット")}{/snippet}
{#snippet recordPanel()}{@render preparing("棋譜")}{/snippet}
{#snippet roomPanel()}{@render preparing("ルームの情報")}{/snippet}
{#if resign && allowResign && myTurn && !finished}
  <Dialog label="投了しますか？" close={() => (resign = false)}>
    <h2>投了しますか？</h2>
    <div class="confirmation">
      <Button onclick={() => (resign = false)}>戻る</Button><Button
        variant="danger"
        disabled={!ready}
        onclick={() => {
          resign = false;
          send({ type: "resign" });
        }}
      >
        投了する
      </Button>
    </div>
  </Dialog>
{/if}
{#if finished && !hideResult && result && snapshot?.outcome}
  <ResultSheet
    outcome={snapshot.outcome}
    reason={result.reason((seat) => {
      const chair = chairs[seat];
      return chair && matchName(chair, cpuOptions);
    })}
    draw={result.draw}
    reasons={result.outcomes}
    {chairs}
    {directions}
    {ownSeat}
    close={() => (hideResult = true)}
    {home}
  />
{/if}

{@render overlay?.()}

<style>
  /*
   * 盤の大きさは画面の大きさから決める（ADR 0018）。ゲームは px を渡さず、
   * 上限を変えたいときだけ自分のクラスで --room-board-max を上書きする。
   */
  header,
  main,
  aside {
    --top-height: 48px;
    --side-width: 300px;
  }
  header {
    --header-chip-height: 22px;
    --header-icon: 28px;
    --mobile-icon: 34px;
    --mobile-heading: 17px;
    --title-size: 16px;
  }
  main {
    --grid-size: 40px;
    --wait-height: 350px;
    --wait-width: 350px;
  }
  header {
    --control: var(--control-sm);
    height: var(--top-height);
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding-inline: var(--s3);
    background: var(--c-surface);
    border-bottom: var(--bw) solid var(--c-border);
    font-size: var(--fs-label);
  }
  .mobile {
    display: none;
  }
  .divider {
    width: var(--bw);
    height: var(--s5);
    background: var(--c-border);
    margin-inline: var(--s1);
  }
  .exit :global(button) {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .header-chip {
    display: inline-flex;
    align-items: center;
    height: var(--header-chip-height);
    padding-inline: var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-small);
    font-weight: var(--fw-ui);
    white-space: nowrap;
  }
  .room-number {
    margin-left: auto;
    white-space: nowrap;
  }
  .header-icon {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .icon {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--bw-strong);
    padding: 3px;
    width: var(--header-icon);
    height: var(--header-icon);
    flex: none;
    border-radius: var(--r-chip);
    background: linear-gradient(
      135deg,
      var(--icon-light, var(--c-border)),
      var(--icon-dark, var(--c-border))
    );
  }
  .icon i {
    background: var(--icon-cell, var(--c-surface));
    border-radius: var(--bw-strong);
  }
  .heading {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-width: 0;
  }
  .heading h1 {
    margin: 0;
    font-size: var(--title-size);
    line-height: 1.25;
    white-space: nowrap;
  }
  .heading span,
  .room-number {
    color: var(--c-muted);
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
  .board {
    width: var(--board-size);
    height: var(--board-size);
  }
  .board.placeholder {
    border-radius: var(--r-panel);
    background: var(--c-border);
  }
  .board.waiting {
    opacity: 0.55;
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
  .status {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 var(--s2) 0 var(--s5);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  .status span {
    flex: 1;
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .status.waiting span {
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-text);
  }
  aside {
    display: none;
  }
  .preparing {
    margin: 0;
    padding: var(--s4);
    font-size: var(--fs-note);
    color: var(--c-muted);
  }
  h2 {
    margin: 0 0 var(--s4);
    font-size: var(--fs-heading);
  }
  .confirmation {
    display: flex;
    gap: var(--s2);
    justify-content: flex-end;
  }

  /*
   * PC: 盤の上下左右の各辺を、札と駒台の 1 組ですき間なく埋める。駒台は盤の辺から
   * 札と間を引いた長さにのびる。盤は、上下の札の段と下の帯を入れて 1 画面に収まる
   * 大きさと、左右の札の列と右の列を入れて収まる大きさの、小さいほうにする。
   */
  @media (min-width: 1024px) {
    main {
      --pad: var(--s3);
      --gap: var(--s2);
      --side: var(--card-width);
      --row: var(--card-height);
      --status-h: 48px;
      --board-by-height: calc(
        100dvh - var(--top-height) - 2 * var(--pad) - 2 * (var(--row) + var(--gap)) -
          var(--status-h) - var(--gap)
      );
      --board-by-width: calc(
        100vw - var(--side-width) - 2 * var(--pad) - 2 * (var(--side) + var(--gap))
      );
      --board-size: max(
        var(--room-board-min, 360px),
        min(var(--board-by-height), var(--board-by-width), var(--room-board-max, 820px))
      );
      --stand-across: calc(var(--board-size) - var(--side) - var(--gap));
      --stand-down: calc(var(--board-size) - var(--row) - var(--gap));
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
      height: var(--row);
    }
    .top-card {
      grid-area: 1 / 2;
      justify-self: start;
    }
    .top-stand {
      grid-area: 1 / 2;
      justify-self: end;
      width: var(--stand-across);
      height: var(--row);
    }
    .right-card {
      grid-area: 2 / 3;
      align-self: start;
    }
    .right-stand {
      grid-area: 2 / 3;
      align-self: end;
      width: var(--row);
      height: var(--stand-down);
    }
    .left-stand {
      grid-area: 2 / 1;
      align-self: start;
      justify-self: end;
      width: var(--row);
      height: var(--stand-down);
    }
    .left-card {
      grid-area: 2 / 1;
      align-self: end;
    }
    .board {
      grid-area: 2 / 2;
    }
    .lobby {
      grid-area: 2 / 2;
      align-self: center;
      justify-self: center;
    }
    .bottom-stand {
      grid-area: 3 / 2;
      justify-self: start;
      width: var(--stand-across);
      height: var(--row);
    }
    .bottom-card {
      grid-area: 3 / 2;
      justify-self: end;
    }
    .status {
      grid-area: 4 / 2;
    }
    aside {
      display: block;
      position: fixed;
      right: 0;
      top: var(--top-height);
      bottom: 0;
      width: var(--side-width);
      background: var(--c-surface);
      border-left: var(--bw) solid var(--c-border);
    }
  }

  /*
   * 幅 1024〜1279px の PC: 右の列と左右の札を細くし、盤を下限（360px）より小さくせずに
   * 横のスクロールを出さない。右の列も札も隠さない。
   */
  @media (min-width: 1024px) and (max-width: 1279px) {
    header,
    main,
    aside {
      --side-width: 240px;
    }
    main {
      --side: 184px;
      --avatar-size: 40px;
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
    header {
      --control: unset;
      padding-inline: var(--s2);
      font-size: var(--fs-body);
    }
    .icon {
      width: var(--mobile-icon);
      height: var(--mobile-icon);
      padding: var(--s1);
    }
    .header-icon {
      width: var(--s6);
      height: var(--s6);
    }
    .desktop {
      display: none;
    }
    .mobile {
      display: block;
    }
    .heading {
      flex: 1;
      display: block;
      line-height: 1.25;
    }
    .heading h1 {
      font-size: var(--mobile-heading);
    }
    .heading span {
      display: block;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: var(--fs-small);
    }
    main {
      --pad: 6px;
      --gap: var(--s1);
      --card-h: 40px;
      --stand-h: 32px;
      --status-h: 52px;
      --avatar-size: 30px;
      --badge-size: 14px;
      --badge-font: 9px;
      --card-name: 12px;
      --card-clock: 17px;
      --turn-size: 16px;
      --board-size: min(
        100vw - 2 * var(--pad),
        100dvh - var(--top-height) - var(--status-h) - 2 * (var(--card-h) + var(--stand-h)) - 6 *
          var(--gap)
      );
      min-height: calc(100dvh - var(--top-height));
      padding: var(--gap) var(--pad) var(--status-h);
    }
    main.waiting {
      --status-h: 88px;
    }
    .stage {
      width: var(--board-size);
      margin-inline: auto;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-areas:
        "tc rc"
        "ts rs"
        "bd bd"
        "ls bs"
        "lc bc";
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
      grid-area: rs;
    }
    .board {
      grid-area: bd;
    }
    .left-stand {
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
    .status {
      position: fixed;
      z-index: 2;
      inset-inline: 0;
      bottom: 0;
      height: var(--status-h);
      border-radius: 0;
      padding: 0 10px 0 var(--s3);
    }
    .status span {
      font-size: var(--fs-note);
      line-height: 1.4;
    }
    .status.waiting {
      display: grid;
      align-content: center;
      justify-items: stretch;
      text-align: center;
      gap: 6px;
      padding: var(--s2) 10px;
    }
  }
</style>
