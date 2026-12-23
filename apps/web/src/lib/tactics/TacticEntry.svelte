<script lang="ts">
  import { tactics } from "@tetraboard/four-shogi/tactics-table";
  import TacticBoard from "./TacticBoard.svelte";
  import type { TacticId } from "@tetraboard/four-shogi/tactics-table";

  let { used }: { used: readonly TacticId[] } = $props();
  const previews = $derived(tactics.filter(({ id }) => used.includes(id)).slice(0, 3));
</script>

<a href="/account/tactics" class="entry">
  <span class="label">
    <b>戦法図鑑</b>
    <span class="count">{used.length}/{tactics.length}</span>
  </span>
  <span class="thumbs" aria-hidden="true">
    {#each previews as tactic (tactic.id)}<span class="thumb"><TacticBoard {tactic} /></span>{/each}
  </span>
  <span class="chevron" aria-hidden="true">›</span>
</a>

<style>
  .entry {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: var(--s2);
    margin-top: var(--s3);
    padding-top: var(--s3);
    border-top: var(--bw) solid var(--c-border);
    color: var(--c-text);
    text-decoration: none;
  }
  .label {
    display: grid;
    gap: calc(var(--s1) / 2);
  }
  .label b {
    font-size: var(--fs-label);
  }
  .count {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .thumbs {
    display: flex;
    gap: var(--s1);
    justify-content: flex-end;
    min-width: 0;
    overflow: hidden;
  }
  .thumb {
    width: var(--tactic-entry-board);
    flex: none;
  }
  .chevron {
    color: var(--c-muted);
    font-size: var(--fs-lobby-title);
  }
</style>
