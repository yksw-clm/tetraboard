<script lang="ts">
  import BoardGuestCard from "./BoardGuestCard.svelte";
  import { boardError, needsBoardLogin } from "./errors";
  import type { BoardPosting } from "./types";

  let {
    posting,
    next,
    creating = false,
  }: {
    posting: Exclude<BoardPosting, "open">;
    next: string;
    creating?: boolean;
  } = $props();
</script>

{#if needsBoardLogin(posting)}
  <BoardGuestCard {next} {creating} />
{:else}
  <p class="board-panel board-muted notice">{boardError(posting)}</p>
{/if}

<style>
  .notice {
    padding: var(--s4);
  }
</style>
