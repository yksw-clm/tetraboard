<script lang="ts">
  import GameMatchCard from "./GameMatchCard.svelte";
  import type { GameMatch } from "./game-matches.ts";

  let { matches, now }: { matches: readonly GameMatch[]; now: number } = $props();
</script>

<ul role="list">
  {#each matches as match (match.publicId)}
    <li><GameMatchCard {match} {now} /></li>
  {/each}
</ul>

<style>
  ul {
    display: grid;
    gap: var(--s2);
    list-style: none;
    padding: 0;
    margin: 0;
  }
</style>
