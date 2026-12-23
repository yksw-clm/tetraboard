<script lang="ts">
  import GameArt from "#lib/lobby/GameArt.svelte";
  import type { BadgeGameId, BadgeKind, BadgeTier } from "./catalog.ts";

  let {
    gameId,
    kind,
    tier,
    count,
    size,
  }: {
    gameId: BadgeGameId;
    kind: BadgeKind;
    tier: BadgeTier;
    count?: number;
    size: number;
  } = $props();

  const star = "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z";
</script>

{#snippet pictogram(x: number, y: number, scale: number, color: string)}
  <g
    transform={`translate(${x - 12 * scale} ${y - 12 * scale}) scale(${scale})`}
    fill="none"
    stroke={color}
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    {#if kind === "games"}
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M12 4v16M4 12h16" />
      <circle cx="8" cy="8" r="2" fill={color} stroke="none" />
      <circle cx="16" cy="16" r="2" fill={color} stroke="none" />
    {:else if kind === "wins"}
      <path d="M7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4m-4 2v4" />
      <path d="M7 4h10v5a5 5 0 1 1-10 0zM9 18h6l1 2H8z" fill={color} />
    {:else if kind === "knockouts"}
      <path d="M5 4l10.5 10.5M19 4L8.5 14.5M12.5 17.5l5-5M6.5 12.5l5 5M17 15l3 3M7 15l-3 3" />
    {:else if kind === "perfect"}
      <path d="M7 4.5h10l4 5L12 20 3 9.5z" fill={color} fill-opacity="0.25" />
      <path d="M3 9.5h18M9.5 4.5 8 9.5l4 10.5 4-10.5-1.5-5" />
    {:else if kind === "tournaments"}
      <path d="M6 20V4m0 1c5-4 8 4 13 0v9c-5 4-8-4-13 0" />
    {/if}
  </g>
{/snippet}

<span class="badge" class:unearned={tier === 0} style:--size={size + "px"} aria-hidden="true">
  <span class="tile">
    <span class="board"><GameArt game={gameId} /></span>
  </span>
  <svg viewBox="0 0 100 100">
    <circle cx="50" cy="35" r="19" fill="var(--c-surface)" />
    {@render pictogram(50, 35, 1.2, "var(--badge-ink)")}
    {#each [26, 50, 74] as x, i (x)}
      <path
        d={star}
        transform={`translate(${x - 10.32} 72.68) scale(0.86)`}
        fill={i < tier ? "var(--c-lobby-lime)" : "none"}
        stroke={i < tier ? "none" : "var(--badge-star-outline)"}
        stroke-width="1.86"
        stroke-linejoin="round"
      />
    {/each}
  </svg>
  {#if tier === 3 && count !== undefined && size >= 48}
    <span class="count">{count.toLocaleString("ja-JP")}</span>
  {/if}
</span>

<style>
  .badge {
    position: relative;
    display: inline-block;
    flex: none;
    width: var(--size);
    height: var(--size);
    vertical-align: middle;
    --badge-ink: var(--c-lobby-green-dark);
    --badge-band: var(--c-lobby-green-dark);
    --badge-star-outline: color-mix(in srgb, var(--c-surface) 38%, transparent);
  }
  .unearned {
    --badge-ink: var(--c-muted);
    --badge-band: var(--c-empty);
    --badge-star-outline: color-mix(in srgb, var(--c-surface) 85%, transparent);
  }
  .tile {
    position: absolute;
    inset: 2%;
    overflow: hidden;
    border-radius: calc(var(--size) * 0.16);
    background: var(--badge-band);
  }
  .board {
    display: block;
    height: 68.75%;
    --lobby-art-ratio: 1.45;
    --lobby-art-inset: 0px;
  }
  .board :global(.art) {
    width: 100%;
    height: 100%;
  }
  .board :global(.frame) {
    border-radius: 0;
  }
  .unearned .board {
    filter: grayscale(1);
    opacity: 0.35;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .count {
    position: absolute;
    top: -8%;
    right: -4%;
    min-width: 2.2em;
    width: max-content;
    padding: 0 0.4em;
    border-radius: var(--r-pill);
    background: var(--c-lobby-lime);
    color: var(--c-lobby-lime-text);
    box-shadow: 0 0 0 var(--bw-badge) var(--c-lobby-green-dark);
    font-size: max(calc(var(--s1) + (var(--s1) + var(--s2)) / 2), calc(var(--size) * 0.19));
    font-weight: var(--fw-strong);
    line-height: 1.35;
    text-align: center;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
