<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import type { Tactic } from "@tetraboard/four-shogi/tactics-table";
  import TacticBoard from "./TacticBoard.svelte";
  import { total, type TacticRecord } from "./data";

  let { tactic, record, open }: { tactic: Tactic; record?: TacticRecord; open: () => void } =
    $props();
</script>

<button type="button" disabled={!record} onclick={open}>
  <TacticBoard tactic={record ? tactic : undefined} />
  {#if record}
    <span class="name"><FitText text={tactic.name} wrap /></span>
    <span class="count"><b>{total(record)}</b>局</span>
    <span class="ranks">
      {#each record.ranks as count, i (i)}
        <span class:r1={i === 0}>{i + 1}位 {count}</span>
      {/each}
      {#if record.draws > 0}<span>引き分け {record.draws}</span>{/if}
    </span>
  {:else}
    <span class="name">???</span>
    <span class="count" aria-hidden="true">–</span>
    <span class="ranks" aria-hidden="true"></span>
  {/if}
</button>

<style>
  button {
    display: grid;
    align-content: start;
    gap: var(--s1);
    min-width: 0;
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-chip);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    text-align: center;
    cursor: pointer;
  }
  button:disabled {
    cursor: default;
    color: var(--c-muted);
    border-style: dashed;
  }
  button:enabled:hover {
    background: var(--c-row);
  }
  .name {
    min-width: 0;
    min-height: 1.3em;
    display: grid;
    align-items: center;
    --fit-base: var(--fs-label);
    font-weight: var(--fw-strong);
    line-height: 1.3;
  }
  .count {
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  .count b {
    color: var(--c-text);
    font-size: var(--fs-note);
  }
  .ranks {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0 var(--s2);
    min-height: 1.3em;
    font-size: var(--fs-compact);
    color: var(--c-muted);
    font-variant-numeric: tabular-nums;
  }
  .r1 {
    color: var(--c-text);
    font-weight: var(--fw-strong);
  }
</style>
