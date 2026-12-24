<script lang="ts">
  import { resultLabel, type MatchResult } from "./records";

  let {
    buckets,
    legend = true,
  }: { buckets: { result: MatchResult; count: number }[]; legend?: boolean } = $props();

  const colors = {
    1: "var(--c-crown)",
    2: "var(--c-mypage-rank-2)",
    3: "var(--c-mypage-rank-3)",
    4: "var(--c-empty)",
    win: "var(--c-crown)",
    draw: "var(--c-mypage-draw)",
    loss: "var(--c-empty)",
  } as Record<MatchResult, string>;
</script>

<div
  class="bar"
  class:empty={!buckets.some(({ count }) => count > 0) && !legend}
  aria-hidden="true"
>
  {#each buckets as { result, count } (result)}
    {#if count > 0}
      <span style:flex={count} style:background={colors[result]}></span>
    {/if}
  {/each}
</div>
{#if legend}<ul role="list">
    {#each buckets as { result, count } (result)}
      <li>
        <span class="dot" style:background={colors[result]}></span>
        <span>{resultLabel(result)}</span>
        <b>{count}</b>
      </li>
    {/each}
  </ul>{/if}

<style>
  .bar {
    display: flex;
    gap: var(--mypage-bar-gap);
    height: var(--mypage-bar-height);
    border-radius: var(--r-pill);
    overflow: hidden;
  }
  .bar > span {
    min-width: var(--mypage-bar-segment-min);
  }
  .bar.empty {
    background: var(--c-row);
  }
  ul {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s1) var(--s4);
    margin: var(--s3) 0 0;
    padding: 0;
    list-style: none;
    font-size: var(--fs-note);
    font-variant-numeric: tabular-nums;
  }
  li {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--s1) var(--s2);
  }
  .dot {
    width: var(--mypage-legend-dot);
    height: var(--mypage-legend-dot);
    border-radius: 50%;
    flex: none;
  }
  b {
    margin-inline-start: auto;
  }
</style>
