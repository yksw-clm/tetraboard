<script lang="ts">
  import Trophy from "@tetraboard/ui/Trophy";
  import { placementGames } from "@tetraboard/rating/public";
  import type { RatedStanding } from "#lib/rating/standing.ts";
  import { resultStanding, signedDelta, type ratedSeatResult } from "./rated-result";

  let {
    gameId,
    result,
  }: {
    gameId: string;
    result: NonNullable<ReturnType<typeof ratedSeatResult>>;
  } = $props();

  const games = $derived(result.games);
  const remaining = $derived(result.remaining);
  const before = $derived(result.placement ? null : result.before);
  const attempts = 4;
  const retryMs = 2000;
  let standing = $state<RatedStanding>();
  let saving = $state(false);
  const rank = $derived(standing && resultStanding(result, standing));

  $effect(() => {
    standing = undefined;
    saving = false;
    if (remaining > 0) return;
    const expectedGames = games;
    const query = before === null ? "" : `?before=${before}`;
    const url = `/api/rated/${encodeURIComponent(gameId)}/standing${query}`;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    saving = true;

    async function check(attempt: number) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (response.ok) {
          const value: RatedStanding = await response.json();
          if (controller.signal.aborted) return;
          if (value.games >= expectedGames) {
            standing = value;
            saving = false;
            return;
          }
        }
      } catch {
        // 一時的につながらないときも、残りの回数で読み直す。
      }
      if (controller.signal.aborted) return;
      if (attempt < attempts) timer = setTimeout(() => void check(attempt + 1), retryMs);
      else saving = false;
    }

    void check(1);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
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
    {#if result.placement}
      <span>
        <strong>レートが決まりました</strong>{#if rank}・ランキング {rank.after}位に載りました{/if}
      </span>
    {:else if rank && rank.before !== null}
      <span>ランキング {rank.before}位 → <strong>{rank.after}位</strong></span>
    {/if}
    {#if saving}<span role="status">結果を保存しています…</span>{/if}
  {/if}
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
