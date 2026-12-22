<script lang="ts">
  import Trophy from "@tetraboard/ui/Trophy";
  import { isPlacement, placementGames } from "@tetraboard/rating/public";

  let {
    rating,
    pill = false,
  }: {
    rating: { rating: number; games: number | null } | null;
    pill?: boolean;
  } = $props();
  const games = $derived(rating?.games ?? 0);
  const placement = $derived(rating?.games !== null && isPlacement(games));
</script>

<span class="rating" class:pill>
  <Trophy muted={placement} />
  {placement ? `認定中 ${games}/${placementGames}局` : rating?.rating}
</span>

<style>
  .rating {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    --trophy-size: var(--fs-note);
  }
  .pill {
    padding: 0 var(--s2);
    border-radius: var(--r-pill);
    background: rgb(255 255 255 / 16%);
    font-size: var(--fs-label);
  }
</style>
