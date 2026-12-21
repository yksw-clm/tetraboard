<script lang="ts">
  import mark from "#lib/assets/brand/tetraboard-mark.svg?no-inline";
  import GameArt from "#lib/lobby/GameArt.svelte";
  import { lobbyGames } from "#lib/lobby/catalog.ts";
  import { ogpHeight, ogpWidth } from "#lib/shell/page-meta.ts";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const games = lobbyGames.toSorted((a, b) => b.seats - a.seats);
</script>

<svelte:head>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#snippet logo()}
  <div class="logo" aria-label="TetraBoard">
    <img src={mark} alt="" />
    <span class="wordmark" aria-hidden="true">
      <span class="tetra"></span><span class="board"></span>
    </span>
  </div>
{/snippet}

<main class="card" style:--width={`${ogpWidth}px`} style:--height={`${ogpHeight}px`}>
  {#if data.game}
    <div class="game">
      <div class="copy">
        {@render logo()}
        <div>
          <h1>{data.game.name}</h1>
          <p class="tagline">ブラウザですぐ遊べる</p>
        </div>
        <p class="domain">tetraboard.net</p>
      </div>
      <div class="hero-art"><GameArt game={data.game.id} crop="board" /></div>
    </div>
  {:else}
    <div class="common">
      {@render logo()}
      <h1 class="tagline">ブラウザですぐ遊べるボードゲーム</h1>
      <div class="tiles">
        {#each games as game (game.id)}
          <div class="tile">
            <GameArt game={game.id} crop="board" />
            <span>{game.name}</span>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</main>

<style>
  .card {
    --page-padding: 56px;
    --hero-width: 504px;
    --hero-radius: 20px;
    --hero-inset: 6px;
    --game-name-size: 94px;
    --tagline-size: 36px;
    --tagline-gap: 20px;
    --domain-size: 26px;
    --mark-size: 56px;
    --mark-inset: 4px;
    --wordmark-height: 36px;
    --logo-gap: 16px;
    --logo-radius: 12px;
    --common-mark-size: 76px;
    --common-wordmark-height: 48px;
    --common-padding: 48px;
    --common-gap: 24px;
    --tile-gap: 16px;
    --tile-label-gap: 8px;
    --tile-label-size: 22px;
    --tile-radius: 12px;
    --tile-inset: 3px;
    --dot-radius: 2px;
    --dot-spacing: 28px;

    width: var(--width);
    height: var(--height);
    overflow: hidden;
    color: white;
    background:
      radial-gradient(circle, var(--c-lobby-dots) var(--dot-radius), transparent var(--dot-radius))
        0 0 / var(--dot-spacing) var(--dot-spacing),
      linear-gradient(135deg, var(--c-lobby-green), var(--c-lobby-green-dark));
    font-family: "Hiragino Sans", var(--font-sans);
  }

  h1,
  p {
    margin: 0;
  }

  .game {
    display: grid;
    grid-template-columns: 1fr var(--hero-width);
    padding-inline: var(--page-padding);
    height: 100%;
  }

  .copy {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: flex-start;
    padding-block: var(--page-padding);
  }

  .game h1 {
    font-size: var(--game-name-size);
    line-height: 1.1;
    font-weight: 800;
  }

  .tagline {
    color: var(--c-lobby-lime);
    font-size: var(--tagline-size);
    font-weight: 700;
  }

  .game .tagline {
    margin-top: var(--tagline-gap);
  }

  .domain {
    font-size: var(--domain-size);
    opacity: 0.8;
  }

  .hero-art {
    align-self: center;
    border-radius: var(--hero-radius);
    overflow: hidden;
    --board-art-inset: var(--hero-inset);
  }

  .common {
    height: 100%;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: var(--common-gap);
    padding: var(--common-padding);
  }

  .common .logo {
    --mark-size: var(--common-mark-size);
    --wordmark-height: var(--common-wordmark-height);
  }

  .tiles {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: var(--tile-gap);
    width: 100%;
  }

  .tile {
    display: grid;
    gap: var(--tile-label-gap);
    text-align: center;
    font-size: var(--tile-label-size);
    font-weight: 700;
    --board-art-inset: var(--tile-inset);
  }

  .tile :global(.art) {
    border-radius: var(--tile-radius);
  }

  .logo {
    display: flex;
    align-items: center;
    gap: var(--logo-gap);
  }

  .logo img {
    width: var(--mark-size);
    height: var(--mark-size);
    padding: var(--mark-inset);
    background: white;
    border-radius: var(--logo-radius);
  }

  .wordmark {
    position: relative;
    aspect-ratio: 485 / 80;
    height: var(--wordmark-height);
  }

  .tetra,
  .board {
    position: absolute;
    inset: 0;
    mask-repeat: no-repeat;
    mask-size: 100% 100%;
  }

  .tetra {
    mask-image: url("#lib/assets/brand/tetraboard-wordmark-tetra.svg");
    background: white;
  }

  .board {
    mask-image: url("#lib/assets/brand/tetraboard-wordmark-board.svg");
    background: var(--c-lobby-lime);
  }
</style>
