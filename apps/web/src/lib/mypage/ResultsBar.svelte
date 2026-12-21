<script lang="ts">
  import { rate, resultLabel, type MatchResult } from "./records";

  let { buckets, total }: { buckets: { result: MatchResult; count: number }[]; total: number } =
    $props();

  const colors = {
    1: "var(--c-crown)",
    2: "var(--c-mypage-rank-2)",
    3: "var(--c-mypage-rank-3)",
    4: "var(--c-empty)",
    win: "var(--c-crown)",
    draw: "var(--c-chip)",
    loss: "var(--c-empty)",
  } as Record<MatchResult, string>;
</script>

<div class="bar" aria-hidden="true">
  {#each buckets as { result, count } (result)}
    {#if count > 0}
      <span style:flex={count} style:background={colors[result]}></span>
    {/if}
  {/each}
</div>
<ul role="list">
  {#each buckets as { result, count } (result)}
    <li>
      <span class="dot" style:background={colors[result]}></span>
      <span>{resultLabel(result)}</span>
      <b>{count}</b>
      {#if result !== "draw"}<small>{rate(count, total)}</small>{/if}
    </li>
  {/each}
</ul>

<style>
  .bar {
    display: flex;
    gap: var(--mypage-bar-gap);
    height: var(--mypage-bar-height);
    border-radius: var(--r-pill);
    overflow: hidden;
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
  small {
    color: var(--c-muted);
    min-width: 4ch;
    text-align: end;
  }
</style>
