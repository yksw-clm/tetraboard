<script lang="ts">
  import type { Tactic } from "@tetraboard/four-shogi/tactics-table";
  import TacticBoard from "./TacticBoard.svelte";

  let { tactic }: { tactic: Tactic } = $props();
</script>

<span class="board"><TacticBoard {tactic} /></span>

<style>
  .board {
    display: block;
    flex: 0 1 var(--tactic-notice-board);
    min-width: 0;
  }
</style>
