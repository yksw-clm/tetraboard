<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 石の盤で使う色。
  import "./stone.css";
  import { setStoneShade } from "./shade";
  import Stone from "./Stone.svelte";
  import StoneDefs from "./StoneDefs.svelte";
  import type { BoardStone } from "./types";

  let { size, stones = [] }: { size: number; stones?: readonly BoardStone[] } = $props();

  const shade = $props.id();
  setStoneShade(shade);

  const padding = 0.7;
  const edge = $derived(size - 1);
  const extent = $derived(edge + padding * 2);
  const lines = $derived(Array.from({ length: size }, (_, index) => index));
  const stoneSize = 0.92;
</script>

<svg class="grid-board" viewBox={`0 0 ${extent} ${extent}`} aria-hidden="true">
  <StoneDefs id={shade} />
  <g transform={`translate(${padding} ${padding})`}>
    {#each lines as i (i)}
      <path d={`M${i} 0v${edge}M0 ${i}h${edge}`} />
    {/each}
    {#each stones as { x, y, color } (y * size + x)}
      <Stone {color} x={x - stoneSize / 2} y={y - stoneSize / 2} size={stoneSize} />
    {/each}
  </g>
</svg>

<style>
  .grid-board {
    display: block;
    width: min(100%, var(--board-size, 100%));
    background: var(--c-grid-board);
  }
  path {
    fill: none;
    stroke: var(--c-grid-board-line);
    stroke-width: 0.04;
  }
</style>
