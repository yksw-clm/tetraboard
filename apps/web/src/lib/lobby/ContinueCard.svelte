<script lang="ts">
  import GameArt from "./GameArt.svelte";
  import type { LobbyGame } from "./catalog";
  import type { PreviousMatch } from "./previous-match";

  let {
    game,
    previous,
    disabled,
    error,
    create,
  }: {
    game: LobbyGame;
    previous: PreviousMatch;
    disabled: boolean;
    error: string;
    create: (withCpus: boolean) => void;
  } = $props();

  const withCpus = $derived(game.canAddCpu && previous.cpus.length > 0);

  const dateFormat = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
  });
</script>

<div class="continue">
  <div class="art"><GameArt game={game.id} /></div>
  <div class="description">
    <span class="eyebrow">前回の続きから</span>
    <strong>{game.name}</strong>
    <span class="detail">
      前回は{previous.kind === "cpu" ? " CPU 戦" : "友達と"}・{dateFormat.format(previous.endedAt)}
    </span>
  </div>
  <div class="actions" class:pair={withCpus}>
    {#if previous.cpus.length === 0 || withCpus}
      <button type="button" class="again" {disabled} onclick={() => create(true)}>
        もう一局
      </button>
    {/if}
    {#if previous.cpus.length > 0}
      <button
        type="button"
        class={withCpus ? "friends" : "again"}
        {disabled}
        onclick={() => create(false)}
      >
        友達を呼ぶ
      </button>
    {/if}
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
  .continue {
    display: grid;
    grid-template-columns: var(--lobby-resume-art) minmax(0, 1fr);
    align-items: center;
    gap: var(--s3) var(--s4);
    padding: var(--s4);
    border: var(--bw) solid var(--c-lobby-panel-border);
    border-radius: var(--r-panel);
    background: var(--c-lobby-panel);
  }
  .art {
    border-radius: var(--r-button);
    overflow: hidden;
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  .description {
    display: grid;
  }
  .eyebrow {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .description strong {
    font-size: var(--fs-lobby-title);
  }
  .detail {
    font-size: var(--fs-label);
  }
  .actions {
    grid-column: 1 / -1;
    display: grid;
    gap: var(--s3);
  }
  .pair {
    grid-template-columns: 1.4fr 1fr;
  }
  button {
    min-height: var(--control-lg);
    border-radius: var(--r-button);
    font-weight: var(--fw-strong);
    font-size: var(--fs-body);
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.65;
    cursor: default;
  }
  button:focus-visible {
    outline: var(--bw-strong) solid var(--c-surface);
    outline-offset: var(--bw-strong);
  }
  .again {
    border: 0;
    background: var(--c-lobby-lime);
    color: var(--c-lobby-lime-text);
  }
  .friends {
    border: var(--bw-badge) solid var(--c-lobby-button-border);
    background: transparent;
    color: var(--c-surface);
  }
  p {
    grid-column: 1 / -1;
    margin: 0;
    font-size: var(--fs-note);
  }
  @media (min-width: 1024px) {
    .continue {
      grid-template-columns: var(--lobby-resume-art) 1fr minmax(var(--lobby-resume-actions), 0.9fr);
    }
    .actions {
      grid-column: auto;
    }
  }
</style>
