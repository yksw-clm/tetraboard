<script lang="ts">
  import { premiumInfoPath } from "#lib/premium/paths.ts";
  import type { AdvantageAccess } from "./access";
  import AdvantageGraph from "./AdvantageGraph.svelte";
  import { advantageLabel, advantageSwings } from "./points";
  import type { Advantage } from "./protocol";

  let {
    access,
    points,
    failed,
    step,
    last,
    go,
    compact = false,
  }: {
    access: AdvantageAccess;
    points: readonly (Advantage | null)[];
    failed: boolean;
    step: number;
    last: number;
    go: (step: number) => void;
    compact?: boolean;
  } = $props();

  const value = $derived(points[step]);
  const swings = $derived(advantageSwings(points));
  const computing = $derived(!failed && points.length <= last);
  const noEndingPoint = $derived(last < points.length && points[last] === null);
</script>

<div class="panel" class:compact class:compact-graph={compact && access === "graph"}>
  {#if access === "entry"}
    <p>形勢のグラフは Premium で見られます。</p>
    <a href={premiumInfoPath}>Premium について</a>
  {:else if access === "graph"}
    <div class="heading">
      <span>
        {#if value}
          <b>{advantageLabel(value.score)}</b>
          {#if value.exact && !compact}<span class="exact">読み切り</span>{/if}
        {:else if computing}
          <span class="muted">計算中…</span>
        {/if}
      </span>
      <span class="muted">
        {#if compact && computing}
          計算中 {points.length} / {last + 1}
        {:else}
          {step} 手目
        {/if}
      </span>
      {#if compact && value?.exact}<span class="exact">読み切り</span>{/if}
    </div>
    {#if !failed || points.length > 0}
      <AdvantageGraph
        {failed}
        {points}
        {swings}
        {step}
        {last}
        {go}
        {compact}
        height={compact ? 56 : 140}
      />
    {/if}
    {#if failed}
      <p>この端末では計算できません</p>
    {:else if computing && !compact}
      <p>計算中 {points.length} / {last + 1}</p>
    {:else if noEndingPoint}
      <p>最後に石を置いた局面までの線です</p>
    {:else if !compact}
      <p>数は、黒から見た終わりの石の差の見込みです</p>
    {/if}
    {#if !compact && swings.length}
      <h3>大きく動いた手</h3>
      <ul>
        {#each swings as swing (swing.step)}
          <li>
            <button
              type="button"
              aria-current={swing.step === step ? "step" : undefined}
              onclick={() => go(swing.step)}
            >
              <span>{swing.step} 手目</span>
              <span class="muted">
                {swing.change > 0 ? "黒" : "白"}に {Math.round(Math.abs(swing.change))}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--s2);
    padding: var(--s3);
  }
  .compact {
    gap: var(--s1);
    padding: var(--s2) var(--s3);
  }
  .compact-graph {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: center;
    padding-block: var(--s1);
  }
  .compact-graph p {
    grid-column: 1 / -1;
  }
  .heading {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font-variant-numeric: tabular-nums;
  }
  .compact .heading {
    flex-direction: column;
    justify-content: center;
    line-height: 1.2;
  }
  .exact {
    margin-left: var(--s1);
    padding-inline: var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-accent-soft);
    font-size: var(--fs-small);
  }
  .compact .exact {
    margin-left: 0;
  }
  .muted,
  p {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  p,
  h3 {
    margin: 0;
  }
  h3 {
    font-size: var(--fs-label);
  }
  a {
    color: var(--c-accent);
    font-size: var(--fs-label);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li button {
    display: flex;
    justify-content: space-between;
    width: 100%;
    padding: var(--s2);
    border: 0;
    border-bottom: var(--bw) solid var(--c-border);
    background: none;
    color: var(--c-text);
    font: inherit;
    font-size: var(--fs-label);
    cursor: pointer;
  }
  li button[aria-current="step"] {
    background: var(--c-accent-soft);
  }
</style>
