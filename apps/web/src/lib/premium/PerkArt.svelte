<script lang="ts">
  import type { PremiumPerk } from "./perks";
  let { art }: { art: PremiumPerk["art"] } = $props();
</script>

<svg viewBox="0 0 48 48" aria-hidden="true" class={art}>
  {#if art === "graph"}
    <path d="M6 30 14 22l6 8 8-14 7 6 7-8" fill="none" stroke-width="3" />
    <path d="M6 24h36" class="line" stroke-width="1.5" />
  {:else if art === "bars"}
    <rect x="8" y="22" width="7" height="18" rx="2" />
    <rect x="20" y="12" width="7" height="28" rx="2" />
    <rect x="32" y="28" width="7" height="12" rx="2" class="second" />
  {:else if art === "gold"}
    <circle cx="24" cy="24" r="15" class="ring" stroke-width="3.5" />
    <circle cx="24" cy="24" r="11" class="face" />
  {:else if art === "piece"}
    <path d="M24 7 35 12 38 41H10L13 12Z" class="piece" stroke-width="2" />
    <text x="24" y="32" text-anchor="middle">玉</text>
  {:else if art === "stone"}
    <circle cx="18" cy="24" r="10" class="black" />
    <circle cx="31" cy="24" r="10" class="white" stroke-width="1.5" />
  {:else}
    <rect x="6" y="10" width="36" height="14" rx="3" class="cover" />
    <circle cx="16" cy="28" r="8" class="face" />
  {/if}
</svg>

<style>
  svg {
    width: 100%;
    height: 100%;
    stroke: var(--c-accent);
    fill: var(--c-accent);
  }
  .line {
    stroke: var(--c-border);
  }
  .second {
    fill: var(--c-chart-2);
    opacity: 0.8;
  }
  .ring {
    fill: none;
    stroke: var(--c-crown);
  }
  .face {
    fill: var(--c-avatar);
    stroke: none;
  }
  .piece {
    fill: var(--c-note-bg);
    stroke: var(--c-gold-text);
  }
  text {
    fill: var(--c-text);
    stroke: none;
    font-size: 15px;
    font-weight: var(--fw-strong);
  }
  .black {
    fill: var(--c-avatar);
    stroke: none;
  }
  .white {
    fill: var(--c-surface);
    stroke: var(--c-muted);
  }
  .cover {
    fill: var(--c-accent-soft);
    stroke: none;
  }
</style>
