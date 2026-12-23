<script lang="ts">
  import Trophy from "@tetraboard/ui/Trophy";
  import { pointsLabel } from "./display.ts";

  let {
    rank,
    people,
    units,
    games,
    band = false,
    champion = false,
  }: {
    rank: number;
    people: number;
    units: number;
    games: number;
    band?: boolean;
    champion?: boolean;
  } = $props();
</script>

<div
  class="stats"
  class:band
  aria-label={band ? "自分の成績" : undefined}
  role={band ? "group" : undefined}
>
  {#if champion}
    <div class="winner"><Trophy /><strong>優勝</strong></div>
  {:else}
    <div>
      <div><strong>{rank}</strong><small>位</small></div>
      <small>{people}人中</small>
    </div>
  {/if}
  <div><div><strong>{pointsLabel(units)}</strong><small>点</small></div></div>
  <div><div><strong>{games}</strong><small>局</small></div></div>
</div>

<style>
  .stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-block-start: var(--s2);
    padding: var(--s2) var(--s3);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .stats > div {
    display: grid;
    align-content: center;
  }
  .stats > div + div {
    border-inline-start: var(--bw) solid var(--c-border);
  }
  strong {
    font-size: var(--fs-lobby-title);
  }
  small {
    font-size: var(--fs-small);
  }
  .stats > .winner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s2);
    --trophy-size: var(--fs-count);
  }
  .stats.band {
    border: var(--bw) solid var(--c-lobby-panel-border);
    border-radius: var(--r-panel);
    background: var(--c-lobby-panel);
  }
  .stats.band > div + div {
    border-color: var(--c-lobby-panel-border);
  }
</style>
