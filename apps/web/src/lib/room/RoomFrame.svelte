<script lang="ts">
  import type { Snippet } from "svelte";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import PlayerCard from "@tetraboard/ui/PlayerCard";
  import WaitingPanel from "./WaitingPanel.svelte";
  import ResultSheet from "./ResultSheet.svelte";
  import type { RoomCommand } from "./connection";
  import {
    chairName,
    cpuLabel,
    formatTime,
    readSeats,
    matchName,
    remainingTime,
    type CpuOption,
    type DisplayClock,
  } from "./presentation";

  let {
    roomId,
    title,
    subtitle,
    headerChips,
    eliminations,
    waitingSubtitle,
    waitingNote,
    startingTime,
    snapshot,
    ready,
    serverTime,
    directions,
    seatOrder,
    clock,
    cpuOptions,
    board,
    stand,
    result,
    allowResign,
    detail,
    error,
    home,
    join,
    send,
  }: {
    roomId: string;
    title: string;
    subtitle: string;
    headerChips: readonly string[];
    eliminations: readonly ({ label: string; message: string } | undefined)[];
    waitingSubtitle: string;
    waitingNote: string;
    startingTime: number;
    snapshot?: RoomSnapshot;
    ready: boolean;
    serverTime: number;
    directions: readonly (string | undefined)[];
    seatOrder: readonly number[];
    clock?: DisplayClock;
    cpuOptions: readonly CpuOption[];
    board: Snippet;
    stand: Snippet<[number, boolean]>;
    result?: {
      reason: string;
      outcomes: ReadonlyMap<number, string>;
      draw: boolean;
      winner?: number;
    };
    allowResign: boolean;
    detail?: string;
    error: string;
    home: () => void;
    join: (seat: number) => void;
    send: (command: RoomCommand) => void;
  } = $props();
  const chairs = $derived(snapshot ? readSeats(snapshot) : []);
  const ownSeat = $derived(snapshot?.yourSeat ?? null);
  const ownChair = $derived(ownSeat === null ? undefined : chairs[ownSeat]);
  const host = $derived(ownChair?.kind === "self" && ownChair.host);
  const allSeated = $derived(chairs.length > 0 && chairs.every((chair) => chair.kind !== "empty"));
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
                ? "ホストが始めると、方角を決めて対局が始まります"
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
<header>
  <div class="desktop exit">
    <Button onclick={home}>{@render exitIcon()}退室</Button>
  </div>
  <div class="mobile">
    <Button variant="ghost" size="icon" aria-label="トップへ" onclick={home}>
      {@render exitIcon()}
    </Button>
  </div>
  <span class="desktop divider" aria-hidden="true"></span>
  <span class="icon" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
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
<main>
  <div class="stage">
    <div class="top-card" data-room-card>{@render card(2)}</div>
    <div class="right-card" data-room-card>{@render card(3)}</div>
    <div class="top-stand">{@render stand(2, false)}</div>
    <div class="right-stand">{@render stand(3, true)}</div>
    <div class="board" class:waiting>{@render board()}</div>
    <div class="left-stand">{@render stand(1, true)}</div>
    <div class="bottom-stand">{@render stand(0, false)}</div>
    <div class="left-card" data-room-card>{@render card(1)}</div>
    <div class="bottom-card" data-room-card>{@render card(0)}</div>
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
<aside>チャットは準備中です</aside>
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
    reason={result.winner !== undefined && chairs[result.winner]
      ? `最後の 1 人になったため、${matchName(chairs[result.winner]!, cpuOptions)}さんの勝ちです。`
      : result.reason}
    draw={result.draw}
    reasons={result.outcomes}
    {chairs}
    {directions}
    {ownSeat}
    close={() => (hideResult = true)}
    {home}
  />
{/if}

<style>
  header {
    height: var(--top-height);
    display: flex;
    align-items: center;
    gap: var(--mock-gap);
    padding-inline: var(--s4);
    background: var(--c-surface);
    border-bottom: var(--bw) solid var(--c-border);
  }
  .mobile {
    display: none;
  }
  .divider {
    width: var(--bw);
    height: var(--control-sm);
    background: var(--c-border);
    margin-inline: var(--s1);
  }
  .exit :global(button) {
    display: flex;
    align-items: center;
    gap: var(--fl-gap);
  }
  .header-chip {
    display: inline-flex;
    align-items: center;
    height: var(--header-chip-height);
    padding-inline: var(--s3);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-note);
    font-weight: var(--fw-ui);
  }
  .room-number {
    margin-left: auto;
  }
  .header-icon {
    width: var(--s6);
    height: var(--s6);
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
    padding: var(--s1);
    width: var(--control);
    height: var(--control);
    flex: none;
    border-radius: var(--r-chip);
    background: linear-gradient(135deg, var(--c-wood), var(--c-wood-dark));
  }
  .icon i {
    background: var(--c-piece);
    border-radius: var(--bw-strong);
  }
  .heading {
    display: flex;
    align-items: center;
    gap: var(--s4);
    min-width: 0;
  }
  .heading h1 {
    margin: 0;
    font-size: var(--result-heading);
    line-height: 1.25;
    white-space: nowrap;
  }
  .heading span,
  .room-number {
    font-size: var(--fs-body);
    color: var(--c-muted);
  }
  main {
    position: relative;
    min-height: calc(100dvh - var(--top-height));
    background-image:
      linear-gradient(var(--c-grid) var(--bw), transparent var(--bw)),
      linear-gradient(90deg, var(--c-grid) var(--bw), transparent var(--bw));
    background-size: var(--grid-size) var(--grid-size);
    background-position-y: calc(-1 * var(--top-height));
  }
  .stage {
    position: relative;
    margin-inline: auto;
    top: var(--stage-top);
    width: var(--board-size);
    height: var(--stage-h);
  }
  .stage > div {
    position: absolute;
  }
  .top-card,
  .right-card,
  .left-card,
  .bottom-card {
    width: var(--card-width);
    height: var(--card-height);
  }
  .top-stand,
  .bottom-stand {
    width: var(--stand-length);
    height: var(--stand-height);
  }
  .right-stand,
  .left-stand {
    width: var(--stand-vertical);
    height: var(--stand-length);
  }
  .top-card {
    top: 0;
    left: 0;
  }
  .top-stand {
    top: 0;
    left: var(--stand-top-x);
  }
  .board {
    top: var(--board-top);
    left: 0;
    width: var(--board-size);
    height: var(--board-size);
  }
  .board.waiting {
    opacity: 0.55;
  }
  .right-card {
    top: var(--board-top);
    left: var(--east-x);
  }
  .right-stand {
    top: var(--east-stand-y);
    left: var(--east-x);
  }
  .left-stand {
    top: var(--west-stand-y);
    left: var(--west-stand-x);
  }
  .left-card {
    top: var(--west-card-y);
    left: var(--west-card-x);
  }
  .bottom-stand {
    top: var(--south-y);
    left: var(--south-stand-x);
  }
  .bottom-card {
    top: var(--south-y);
    left: var(--south-card-x);
  }
  .status {
    top: var(--status-y);
    width: 100%;
    height: var(--status-h);
    display: flex;
    align-items: center;
    gap: var(--mock-gap);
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
  .lobby {
    top: calc(var(--board-top) + (var(--board-size) - var(--wait-height)) / 2);
    left: 50%;
    transform: translateX(-50%);
    width: var(--wait-width);
  }
  aside {
    display: none;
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
  @media (min-width: 1400px) {
    main {
      margin-right: var(--side-width);
    }
    aside {
      display: block;
      position: absolute;
      right: 0;
      top: var(--top-height);
      bottom: 0;
      width: var(--side-width);
      background: var(--c-surface);
      border-left: var(--bw) solid var(--c-border);
      padding: var(--s4);
      font-size: var(--fs-note);
      color: var(--c-muted);
    }
  }
  @media (max-width: 1023px) {
    header {
      height: var(--mobile-top);
      padding-inline: var(--s2);
      gap: var(--s2);
    }
    .icon {
      width: var(--mobile-icon);
      height: var(--mobile-icon);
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
    .room-number {
      display: none;
    }
    main {
      min-height: calc(100dvh - var(--mobile-top));
      background-position-y: calc(-1 * var(--mobile-top));
      padding: var(--s2) var(--mock-gap) var(--mobile-wait-status);
    }
    .stage {
      top: 0;
      width: 100%;
      max-width: var(--mobile-board);
      height: auto;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--fl-gap);
    }
    .stage > div {
      position: static;
      width: auto;
      height: auto;
    }
    .stage .top-card,
    .stage .right-card,
    .stage .left-card,
    .stage .bottom-card {
      height: var(--mobile-card);
    }
    .stage .top-stand,
    .stage .right-stand,
    .stage .left-stand,
    .stage .bottom-stand {
      height: var(--mobile-stand);
    }
    .board {
      grid-column: 1 / -1;
    }
    .stage .status {
      position: fixed;
      z-index: 2;
      top: auto;
      inset-inline: 0;
      bottom: 0;
      height: var(--mobile-status);
      border-radius: 0;
      padding: 0 var(--mock-gap) 0 var(--s3);
    }
    .status span {
      font-size: var(--fs-note);
      line-height: 1.4;
    }
    .stage .status.waiting {
      --control: var(--control-lg);
      height: var(--mobile-wait-status);
      display: grid;
      align-content: center;
      justify-items: stretch;
      text-align: center;
      gap: var(--fl-gap);
      padding: var(--s2) var(--mock-gap);
    }
    .stage .lobby {
      position: absolute;
      top: calc(var(--wait-top) - var(--mobile-top) - var(--s2));
      left: var(--mock-gap);
      right: var(--mock-gap);
      transform: none;
    }
  }
</style>
