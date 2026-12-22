<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import type { GameView } from "./game-view";

  let {
    status,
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
</script>

<div class="status" class:waiting class:with-actions={!reopen && (!!actions?.length || !!rematch)}>
  <span role="status">
    {#if waiting || reopen}
      {#each status.split(/(?<=、)/) as phrase}<span class="phrase">{phrase}</span>{/each}
    {:else}
      {status}
    {/if}
  </span>
  {#if reopen}
    <Button variant="primary" onclick={reopen.onclick}>{reopen.label}</Button>
  {:else if toggleReady}
    <Button variant={ownReady ? undefined : "primary"} disabled={!ready} onclick={toggleReady}>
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
  .status span {
    flex: 1;
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .phrase {
    display: inline-block;
  }
  .actions {
    display: flex;
    gap: var(--s1);
  }
  .status.waiting span {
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
    .status.with-actions span {
      font-size: var(--fs-note);
      line-height: 1.2;
    }
  }
  @media (max-width: 1023px) {
    .status {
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
    .status.with-actions {
      display: grid;
      align-content: center;
      gap: 2px;
    }
    .with-actions .actions {
      --control-sm: 28px;
      justify-content: end;
    }
  }
</style>
