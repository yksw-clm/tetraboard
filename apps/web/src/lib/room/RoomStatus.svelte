<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import Button from "@tetraboard/ui/Button";
  import { observeResize } from "@tetraboard/ui/observe-resize";
  import { onMount, untrack } from "svelte";
  import type { GameNotice, GameView } from "./game-view";

  let {
    status,
    notice,
    waiting,
    ready,
    ownReady,
    reviewSettings = false,
    toggleReady,
    rematch,
    showResult,
    resign,
    myTurn,
    actions,
    reopen,
    tournamentNext,
  }: {
    status: string;
    tournamentNext?: string;
    notice?: GameNotice | undefined;
    waiting: boolean;
    ready: boolean;
    ownReady: boolean;
    reviewSettings?: boolean;
    toggleReady?: () => void;
    rematch?: () => void;
    showResult?: (event: MouseEvent) => void;
    resign?: () => void;
    myTurn: boolean;
    actions?: GameView["play"]["actions"];
    /** 接続の数の上限で止まったときのつなぎ直すボタン。ほかのボタンより先に出す。 */
    reopen?: { readonly label: string; readonly onclick: () => void };
  } = $props();
  let active = $state<GameNotice>();
  const noticeKey = $derived(notice?.key);
  $effect(() => {
    if (noticeKey === undefined) {
      active = undefined;
      return;
    }
    const current = untrack(() => notice!);
    active = current;
    const timer = setTimeout(() => (active = undefined), current.durationMs);
    return () => clearTimeout(timer);
  });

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
    void active;
    void actions;
    void rematch;
    void showResult;
    void resign;
    void toggleReady;
    void reopen;
    void tournamentNext;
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
  <span class="status-text" role="status" bind:this={label}>
    {#if active}
      {#key active.key}
        <span class="notice" class:emphasis={active.emphasis}>
          {@render active.visual?.()}
          <span class="notice-copy">
            <span class="notice-label"><FitText text={active.label} /></span>
            <FitText text={active.text} wrap />
          </span>
        </span>
      {/key}
    {:else if waiting || reopen}
      {#each status.split(/(?<=、)/) as phrase}<span class="phrase">{phrase}</span>{/each}
    {:else}
      {status}
    {/if}
  </span>
  {#if reopen}
    <Button variant="primary" onclick={reopen.onclick}>{reopen.label}</Button>
  {:else if tournamentNext}
    <Button variant="primary" href={tournamentNext}>次の対局へ</Button>
  {:else if toggleReady}
    <Button
      class={reviewSettings ? "ready review-settings" : "ready"}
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
  .status-text {
    position: relative;
    flex: 1;
    min-width: 0;
    align-self: stretch;
    align-content: center;
    max-height: 100%;
    overflow: hidden;
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .notice {
    position: absolute;
    inset: 0;
    display: flex;
    gap: var(--s2);
    align-items: center;
    pointer-events: none;
    overflow: hidden;
    animation: notice-in var(--duration-tactic-notice) ease-out;
  }
  .emphasis {
    border-top: var(--bw-strong) solid var(--c-crown);
  }
  .notice-copy {
    display: grid;
    flex: 1;
    min-width: 0;
    color: var(--c-text);
    font-size: var(--fs-compact);
    line-height: 1.25;
    --fit-base: var(--fs-label);
  }
  .notice-label {
    min-width: 0;
    color: var(--c-muted);
    --fit-base: var(--fs-compact);
  }
  @keyframes notice-in {
    from {
      opacity: 0;
      transform: translateY(var(--s1));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .notice {
      animation: none;
    }
  }
  .status :global(.review-settings) {
    box-shadow: 0 0 0 var(--bw-strong) var(--c-accent-soft);
  }
  .phrase {
    display: inline-block;
  }
  .actions {
    display: flex;
    flex: none;
    gap: var(--s1);
  }
  .status.waiting .status-text {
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
    .status.with-actions .status-text {
      font-size: var(--fs-note);
      line-height: 1.2;
    }
  }
  @media (max-width: 1023px) {
    .status {
      border-radius: 0;
      padding: 0 10px 0 var(--s3);
    }
    .status-text {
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
