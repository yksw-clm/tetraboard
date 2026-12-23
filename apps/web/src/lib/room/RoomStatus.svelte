<script lang="ts">
  import { playingRoomHref } from "#lib/room/playing-elsewhere.ts";
  import Button from "@tetraboard/ui/Button";
  import { observeResize } from "@tetraboard/ui/observe-resize";
  import { onMount } from "svelte";
  import type { GameView } from "./game-view";

  let {
    status,
    playingRoomId,
    waiting,
    ready,
    ownReady,
    toggleReady,
    rematch,
    showResult,
    resign,
    myTurn,
    actions,
    reopen,
  }: {
    status: string;
    playingRoomId?: string | undefined;
    waiting: boolean;
    ready: boolean;
    ownReady: boolean;
    toggleReady?: () => void;
    rematch?: () => void;
    showResult?: (event: MouseEvent) => void;
    resign?: () => void;
    myTurn: boolean;
    actions?: GameView["play"]["actions"];
    /** 接続の数の上限で止まったときのつなぎ直すボタン。ほかのボタンより先に出す。 */
    reopen?: { readonly label: string; readonly onclick: () => void };
  } = $props();
  const MIN_FONT = 9;
  let box: HTMLDivElement;
  let label: HTMLSpanElement;
  /*
   * 帯の高さは、ボタンの有無や数によらず同じにする（盤と札を動かさないため。ADR 0160）。文は帯の中で折り返し、
   * それでも入らないときだけ、入るまで 0.5px ずつ小さくする。省略はしない。
   */
  function fit() {
    label.style.fontSize = "";
    let size = Number.parseFloat(getComputedStyle(label).fontSize);
    while (size > MIN_FONT && label.scrollHeight > label.clientHeight) {
      size = Math.max(MIN_FONT, size - 0.5);
      label.style.fontSize = `${size}px`;
    }
  }
  $effect(() => {
    void status;
    void playingRoomId;
    void actions;
    void rematch;
    void showResult;
    void resign;
    void toggleReady;
    void reopen;
    fit();
  });
  onMount(() => observeResize(box, fit));
</script>

<div
  bind:this={box}
  class="status"
  class:waiting
  class:with-ready={!reopen && !!toggleReady}
  class:with-actions={!reopen && (!!actions?.length || !!rematch)}
>
  <span role="status" bind:this={label}>
    {#if waiting || reopen}
      {#each status.split(/(?<=、)/) as phrase}<span class="phrase">{phrase}</span>{/each}
    {:else}
      {status}
    {/if}
  </span>
  {#if reopen}
    <Button variant="primary" onclick={reopen.onclick}>{reopen.label}</Button>
  {:else if playingRoomId}
    <Button variant="primary" href={playingRoomHref(playingRoomId)}>対局へ戻る</Button>
  {:else if toggleReady}
    <Button
      class="ready"
      variant={ownReady ? undefined : "primary"}
      disabled={!ready}
      onclick={toggleReady}
    >
      {ownReady ? "準備を取り消す" : "準備完了"}
    </Button>
  {:else if showResult}
    <div class="actions">
      <Button onclick={showResult}>結果を見る</Button>
      {#if rematch}<Button variant="primary" onclick={rematch}>対局を始める</Button>{/if}
    </div>
  {:else if actions?.length}
    <div class="actions">
      {#each actions as { label, onclick, disabled } (label)}
        <Button size="small" disabled={!ready || disabled} {onclick}>{label}</Button>
      {/each}
      {#if resign}
        <Button size="small" variant="danger" disabled={!ready || !myTurn} onclick={resign}>
          投了
        </Button>
      {/if}
    </div>
  {:else if resign}
    <Button variant="danger" disabled={!ready || !myTurn} onclick={resign}>投了</Button>
  {/if}
</div>

<style>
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
  /* 字の大きさは文の箱にだけ当て、句の塊は受け継ぐ。fit() で小さくすると句の塊も一緒に小さくなる（ADR 0163）。 */
  .status > [role="status"] {
    flex: 1;
    min-width: 0;
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .phrase {
    display: inline-block;
  }
  [role="status"] {
    max-height: 100%;
    overflow: hidden;
  }
  .actions {
    display: flex;
    flex: none;
    gap: var(--s1);
  }
  .status.waiting > [role="status"] {
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-text);
  }
  @media (min-width: 1024px) {
    /* 2 人用の盤の幅でも、文を 2 行までにしてボタンと 1 行に並べるため、余白を詰め、文をスマホの帯と同じ大きさにする。 */
    .status.with-actions {
      gap: var(--s1);
      padding-left: var(--s3);
    }
    .status.with-actions > [role="status"] {
      font-size: var(--fs-note);
      line-height: 1.2;
    }
  }
  @media (max-width: 1023px) {
    .status {
      border-radius: 0;
      padding: 0 10px 0 var(--s3);
    }
    .status > [role="status"] {
      font-size: var(--fs-note);
      line-height: 1.4;
    }
    .status.waiting {
      padding-inline: 10px;
      text-align: center;
    }
    /*
     * 準備完了のボタンも文と 1 行に並べ、待機の帯を対局中と同じ高さに保つ（ADR 0163）。文は左に寄せて
     * 2 行まで折り返す。ボタンは帯の上下に 4px ずつ残す高さ（44px）にし、文より大きい字で目立たせる。
     */
    .status.waiting.with-ready {
      gap: var(--s2);
      padding: 0 var(--s1) 0 var(--s3);
      text-align: start;
    }
    .with-ready :global(.ready) {
      flex: none;
      height: calc(var(--room-status-mobile) - 2 * var(--s1));
      font-size: var(--fs-body);
      font-weight: var(--fw-strong);
    }
    /* ボタンがあっても文と 1 行に並べ、帯をボタンのないときと同じ高さに保つ。 */
    .status.with-actions {
      gap: var(--s1);
    }
  }
</style>
