<script lang="ts">
  import Trophy from "@tetraboard/ui/Trophy";
  import { placementGames } from "@tetraboard/rating/public";
  import { signedDelta } from "#lib/room/rated-result.ts";
  import type { ReplaySeatRating } from "./record";

  let { rating }: { rating: ReplaySeatRating | null } = $props();
</script>

{#if rating}
  <div class="rating">
    {#if rating.kind === "cpu"}
      <Trophy />{rating.rating}
    {:else if rating.games <= placementGames}
      <Trophy muted />認定中 {rating.games}/{placementGames}局
    {:else}
      {@const delta = rating.after - rating.before}
      <Trophy /><span>{rating.before} →</span>
      <strong class="after">{rating.after}</strong>
      <strong class:up={delta > 0}>{signedDelta(delta)}</strong>
    {/if}
  </div>
{/if}

<style>
  .rating {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--s1);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    font-size: var(--fs-small);
    line-height: 1.3;
    color: var(--c-muted);
    --trophy-size: var(--fs-small);
  }
  .rating :global(svg) {
    align-self: center;
  }
  strong {
    font-weight: var(--fw-strong);
  }
  .after {
    color: var(--c-text);
  }
  .up {
    color: var(--c-accent-text);
  }
</style>
