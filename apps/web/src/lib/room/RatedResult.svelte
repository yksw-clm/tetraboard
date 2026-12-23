<script lang="ts">
  import Trophy from "@tetraboard/ui/Trophy";
  import { placementGames } from "@tetraboard/rating/public";
  import type { RatedStanding } from "#lib/rating/standing.ts";
  import { resultStanding, signedDelta, type ratedSeatResult } from "./rated-result";

  let {
    gameId,
    result,
    saved,
  }: {
    gameId: string;
    saved: boolean;
    result: NonNullable<ReturnType<typeof ratedSeatResult>>;
  } = $props();

  const games = $derived(result.games);
  const remaining = $derived(result.remaining);
  const before = $derived(result.placement ? null : result.before);
  const standingUrl = $derived(
    saved && remaining === 0
      ? `/api/rated/${encodeURIComponent(gameId)}/standing?games=${games}`
      : null,
  );
  let standing = $state<RatedStanding>();
  const rank = $derived(standing && resultStanding(result, standing));

  $effect(() => {
    const url = standingUrl;
    standing = undefined;
    if (url === null) return;
    const controller = new AbortController();

    async function readStanding(endpoint: string) {
      try {
        const response = await fetch(endpoint, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        const value: RatedStanding = response.ok ? await response.json() : { saved: false };
        if (!controller.signal.aborted) standing = value;
      } catch {
        if (!controller.signal.aborted) standing = { saved: false };
      }
    }

    void readStanding(url);
    return () => controller.abort();
  });
</script>

<div class="rated-box">
  {#if remaining > 0}
    <span class="dots" aria-hidden="true">
      {#each Array(placementGames) as _, index (index)}
        <i class:filled={index < games}></i>
      {/each}
    </span>
    <span>認定中 {games}/{placementGames}局・あと {remaining} 局でレートが決まります</span>
  {:else}
    <div class="rated-main">
      <Trophy />
      {#if before !== null}
        <span class="before">{before} →</span>
      {/if}
      <strong>{result.after}</strong>
      {#if before !== null}
        <span class="delta" class:up={result.delta > 0}>{signedDelta(result.delta)}</span>
      {/if}
    </div>
  {/if}
  <div role="status">
    {#if !saved}
      結果を保存しています…
    {:else if remaining === 0}
      {#if result.placement}
        <strong>レートが決まりました</strong>{#if rank}・ランキング {rank.after}位に載りました{/if}
      {:else if rank && rank.before !== null}
        ランキング {rank.before}位 → <strong>{rank.after}位</strong>
      {/if}
      {#if standing?.saved === false}
        <a href={`/games/${encodeURIComponent(gameId)}/ranking?type=rating`}>
          順位はランキングのページで確かめられます
        </a>
      {/if}
    {/if}
  </div>
</div>

<style>
  .rated-box {
    display: grid;
    gap: var(--s1);
    padding: var(--s3);
    border-radius: var(--r-panel);
    background: var(--c-row);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  [role="status"]:empty {
    position: absolute;
  }
  strong {
    color: var(--c-text);
  }
  .rated-main {
    display: flex;
    align-items: center;
    gap: var(--s2);
    font-size: var(--fs-heading);
    font-variant-numeric: tabular-nums;
  }
  .before,
  .delta {
    font-size: var(--fs-body);
    font-weight: var(--fw-ui);
  }
  .delta {
    margin-inline-start: var(--s3);
    font-weight: var(--fw-strong);
  }
  .up {
    color: var(--c-accent-text);
  }
  .dots {
    display: flex;
    gap: var(--s1);
  }
  .dots i {
    width: 22px;
    height: 8px;
    border-radius: var(--r-pill);
    background: var(--c-border);
  }
  .dots .filled {
    background: var(--c-accent);
  }
</style>
