<script lang="ts">
  import GameArt from "./GameArt.svelte";
  import type { LobbyGame } from "./catalog";

  let { game, open }: { game: LobbyGame; open?: (event: MouseEvent) => void } = $props();
</script>

{#snippet content()}
  <div class="illustration" class:upcoming={!open}>
    <div class="art"><GameArt game={game.id} /></div>
    <span class="seats">{game.seats}人</span>
    {#if !open}<span class="badge">準備中</span>{/if}
  </div>
  <span class="name">{game.name}</span>
  {#if !open}<span class="note">もうすぐ遊べます</span>{/if}
{/snippet}

{#if open}
  <button type="button" class="card" aria-haspopup="dialog" onclick={open}>
    {@render content()}
  </button>
{:else}
  <div class="card">{@render content()}</div>
{/if}

<style>
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    text-align: left;
    padding: 0 0 var(--s3);
    border: 0;
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  button {
    cursor: pointer;
  }
  .illustration {
    position: relative;
    width: 100%;
    border-radius: var(--r-panel) var(--r-panel) 0 0;
    overflow: hidden;
  }
  .upcoming .art {
    filter: grayscale(0.85) opacity(0.65);
  }
  .seats,
  .badge {
    position: absolute;
    left: var(--s2);
    padding: calc(var(--s1) / 2) var(--s2);
    border-radius: var(--r-pill);
    font-size: var(--fs-small);
    font-weight: var(--fw-strong);
  }
  .seats {
    bottom: var(--s2);
    background: var(--c-surface);
  }
  .badge {
    top: var(--s2);
    background: var(--c-chip-text);
    color: var(--c-surface);
  }
  .name {
    padding: var(--s2) var(--s3) 0;
    font-size: var(--fs-lobby-game);
    font-weight: var(--fw-strong);
  }
  .note {
    padding: 0 var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
</style>
