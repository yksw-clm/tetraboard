<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 石の表示で使う色。
  import "./stone.css";
  import type { StoneColor } from "./types";

  let {
    color,
    size = 1,
    x = 0,
    y = 0,
  }: {
    color: StoneColor;
    size?: number;
    x?: number;
    y?: number;
  } = $props();
</script>

<circle
  cx={x + size / 2}
  cy={y + size / 2}
  r={size * 0.46}
  class="stone-disc"
  style:fill={`var(--c-stone-${color})`}
  style:stroke={`var(--c-stone-${color}-edge)`}
/>

<style>
  .stone-disc {
    stroke-width: 0.04;
  }
</style>
