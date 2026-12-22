<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import GameArt from "./GameArt.svelte";
  import type { LobbyGame } from "./catalog";

  let {
    game,
    href,
    favorite,
    onfavorite,
  }: {
    game: LobbyGame;
    href?: string;
    favorite: boolean;
    onfavorite: (event: MouseEvent) => void;
  } = $props();
</script>

{#snippet content()}
  <div class="illustration" class:upcoming={!href}>
    <div class="art"><GameArt game={game.id} /></div>
    <span class="seats">{game.seats}人</span>
    {#if !href}<span class="badge">準備中</span>{/if}
  </div>
  <span class="name"><FitText text={game.name} /></span>
  {#if !href}<span class="note">もうすぐ遊べます</span>{/if}
{/snippet}

<div class="wrap">
  {#if href}
    <a class="card" {href}>
      {@render content()}
    </a>
  {:else}
    <div class="card">{@render content()}</div>
  {/if}
  <button
    type="button"
    class="star"
    data-favorite-game={game.id}
    aria-pressed={favorite}
    aria-label={`${game.name}をお気に入りにする`}
    onclick={onfavorite}
  >
    <span class="star-disc">
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path
          d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"
          fill={favorite ? "currentColor" : "none"}
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  </button>
</div>

<style>
  .wrap {
    position: relative;
    height: 100%;
  }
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
  a {
    color: inherit;
    text-decoration: none;
    transition:
      transform var(--dur-base) var(--ease-enter),
      box-shadow var(--dur-base) var(--ease-enter);
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover {
      transform: translateY(var(--lift));
      box-shadow: var(--shadow-lift);
    }
  }
  a:active {
    transform: scale(var(--card-press-scale));
    box-shadow: var(--shadow-panel);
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
    --fit-base: var(--fs-lobby-game);
    line-height: var(--lobby-game-name-height);
  }
  .note {
    padding: 0 var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .star {
    position: absolute;
    top: var(--s1);
    right: var(--s1);
    display: grid;
    place-items: center;
    width: var(--lobby-favorite-hit);
    height: var(--lobby-favorite-hit);
    padding: 0;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--c-muted);
    cursor: pointer;
  }
  .star-disc {
    display: grid;
    place-items: center;
    width: var(--lobby-favorite-disc);
    height: var(--lobby-favorite-disc);
    border-radius: inherit;
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    transition: transform var(--dur-fast) var(--ease-enter);
  }
  .star svg {
    width: var(--lobby-favorite-icon);
    height: var(--lobby-favorite-icon);
  }
  .star[aria-pressed="true"] {
    color: var(--c-crown);
  }
  .star:focus-visible {
    outline: none;
  }
  .star:focus-visible .star-disc {
    outline: var(--bw-strong) solid var(--focus-color);
    outline-offset: var(--bw-strong);
  }
  .star:active .star-disc {
    transform: scale(var(--press-scale));
  }
</style>
