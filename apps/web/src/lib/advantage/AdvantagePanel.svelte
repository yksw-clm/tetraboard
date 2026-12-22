<script lang="ts">
  import PremiumPreview from "#lib/premium/PremiumPreview.svelte";
  import type { AdvantageAccess } from "./access";
  import AdvantageGraph from "./AdvantageGraph.svelte";
  import { advantageLabel, advantageSwings } from "./points";
  import type { Advantage } from "./protocol";
  import { samplePoints, sampleStep } from "./sample";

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

  const ignoreSampleSeek = () => {};
</script>

{#snippet graph(
  graphPoints: readonly (Advantage | null)[],
  graphStep: number,
  graphLast: number,
  seek: (step: number) => void,
  graphFailed: boolean,
  sample = false,
)}
  {@const value = graphPoints[graphStep]}
  {@const swings = advantageSwings(graphPoints)}
  {@const computing = !graphFailed && graphPoints.length <= graphLast}
  {@const noEndingPoint = graphLast < graphPoints.length && graphPoints[graphLast] === null}
  {@const lineOnly = sample && compact}
  <div
    class="panel"
    class:compact
    class:compact-graph={compact && !lineOnly}
    class:line-only={lineOnly}
  >
    {#if !lineOnly}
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
            計算中 {graphPoints.length} / {graphLast + 1}
          {:else}
            {graphStep} 手目
          {/if}
        </span>
        {#if compact && value?.exact}<span class="exact">読み切り</span>{/if}
      </div>
    {/if}
    {#if !graphFailed || graphPoints.length > 0}
      <AdvantageGraph
        failed={graphFailed}
        points={graphPoints}
        {swings}
        step={graphStep}
        last={graphLast}
        go={seek}
        {compact}
        height={compact ? 56 : 140}
      />
    {/if}
    {#if graphFailed}
      <p>この端末では計算できません</p>
    {:else if computing && !compact}
      <p>計算中 {graphPoints.length} / {graphLast + 1}</p>
    {:else if noEndingPoint}
      <p>最後に石を置いた局面までの線です</p>
    {:else if !compact}
      <p>数は、黒から見た終わりの石の差の見込みです</p>
    {/if}
    {#if !sample && !compact && swings.length}
      <h3>大きく動いた手</h3>
      <ul>
        {#each swings as swing (swing.step)}
          <li>
            <button
              type="button"
              aria-current={swing.step === graphStep ? "step" : undefined}
              onclick={() => seek(swing.step)}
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
  </div>
{/snippet}

{#if access === "entry"}
  <div class="entry">
    <PremiumPreview
      layout={compact ? "side" : "below"}
      title={compact ? "形勢は Premium 限定です。" : "形勢のグラフは Premium で見られます。"}
      body={compact ? undefined : "手ごとの形勢を線で見られます。"}
    >
      {#snippet preview()}
        {@render graph(
          samplePoints,
          sampleStep,
          samplePoints.length - 1,
          ignoreSampleSeek,
          false,
          true,
        )}
      {/snippet}
    </PremiumPreview>
  </div>
{:else if access === "graph"}
  {@render graph(points, step, last, go, failed)}
{/if}

<style>
  .entry {
    --premium-preview-padding: 0;
  }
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
  .line-only {
    padding: 0;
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
