<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 石の表示で使う色。
  import "./stone.css";
  import { getStoneShade } from "./shade";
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
  const shade = getStoneShade();
</script>

<g class="stone">
  <circle cx={x + size / 2} cy={y + size / 2 + size * 0.055} r={size * 0.46} class="stone-shadow" />
  <circle
    cx={x + size / 2}
    cy={y + size / 2}
    r={size * 0.46}
    class="stone-disc"
    style:fill={shade ? `url(#${shade}-${color})` : `var(--c-stone-${color})`}
    style:stroke={`var(--c-stone-${color}-edge)`}
  />
</g>

<style>
  .stone-shadow {
    fill: var(--stone-shadow, transparent);
  }
  .stone-disc {
    stroke-width: var(--stone-edge-width, 0.04);
  }
</style>
