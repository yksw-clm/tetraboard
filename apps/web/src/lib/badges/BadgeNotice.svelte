<script lang="ts">
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import Badge from "./Badge.svelte";
  import BadgeDetail from "./BadgeDetail.svelte";
  import BadgeEarnedList from "./BadgeEarnedList.svelte";
  import type { BadgeGameId, BadgeProgress } from "./catalog.ts";

  let { gameId, badges }: { gameId: BadgeGameId; badges: BadgeProgress[] } = $props();
  let open = $state(false);
  const single = $derived(badges.length === 1 ? badges[0] : undefined);
  const game = $derived(lobbyGame(gameId)?.name);
  const title = $derived(single ? "バッジを獲得" : `バッジを ${badges.length} つ獲得`);
  // 2 行目は項目の間でだけ折り返す（項目の途中で切らず、文字も小さくしない）。
  const parts = $derived([
    ...(single ? [game] : []),
    ...badges.map(({ def, tier }) => `${def.name} ★${tier}`),
  ]);
  // 40px の絵には累計の数を出さないので、★3 の数は読み上げで伝える。
  const spoken = $derived(
    badges
      .map(
        ({ def, tier, count }) =>
          `${def.name} 星${tier}${tier === 3 ? ` 累計${count.toLocaleString("ja-JP")}${def.unit}` : ""}`,
      )
      .join("、"),
  );
</script>

<div class="notice" class:earned={badges.length > 0} role="status">
  <div class="clip">
    {#if badges.length}
      <button type="button" aria-label={`${title} ${game} ${spoken}`} onclick={() => (open = true)}>
        <span class="stack" class:many={!single} aria-hidden="true">
          {#each badges as { def, tier, count } (def.kind)}
            <span><Badge {gameId} kind={def.kind} {tier} {count} size={40} /></span>
          {/each}
        </span>
        <span class="copy">
          <strong>{title}</strong>
          <span class="summary">
            {#each parts as part, index (index)}<span>
                {part}{index < parts.length - 1 ? " ·" : ""}
              </span>{" "}{/each}
          </span>
        </span>
        <span class="chevron" aria-hidden="true">›</span>
      </button>
    {/if}
  </div>
</div>

{#if open && single}
  <BadgeDetail {gameId} badge={single} show="progress" close={() => (open = false)} />
{:else if open && badges.length}
  <BadgeEarnedList {gameId} {badges} close={() => (open = false)} />
{/if}

<style>
  .notice {
    display: grid;
    grid-template-rows: 0fr;
    margin-block-start: calc(-1 * var(--result-gap, 0px));
    opacity: 0;
    transition:
      grid-template-rows 180ms ease,
      margin-block-start 180ms ease,
      opacity 180ms ease;
  }
  .earned {
    grid-template-rows: 1fr;
    margin-block-start: 0;
    opacity: 1;
  }
  /* 部品と結果が同じ描画までに届いた場合も、高さ 0 から広げる。 */
  @starting-style {
    .earned {
      grid-template-rows: 0fr;
      margin-block-start: calc(-1 * var(--result-gap, 0px));
      opacity: 0;
    }
  }
  .clip {
    min-height: 0;
    overflow: hidden;
  }
  button {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s2);
    width: 100%;
    padding: var(--s2);
    border: 0;
    border-radius: var(--r-chip);
    background: var(--c-own);
    color: var(--c-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  button:focus-visible {
    outline: var(--bw-strong) solid var(--c-accent);
    outline-offset: calc(-1 * var(--bw-strong));
  }
  .stack {
    display: flex;
    align-items: center;
  }
  .stack > span {
    display: grid;
  }
  /* 重ねたバッジは、丸いメダルに沿った白い縁で 1 枚ずつ区切る（後のメダルの縁が前のメダルに重なる）。 */
  .many > span {
    position: relative;
    padding: var(--bw-strong);
    border-radius: 50%;
    background: var(--c-surface);
  }
  .many > span + span {
    margin-inline-start: calc(-1 * var(--s4));
  }
  .copy {
    display: grid;
    min-width: 0;
    font-size: var(--fs-label);
  }
  .summary > span {
    white-space: nowrap;
  }
  strong,
  .chevron {
    color: var(--c-accent-text);
  }
  .chevron {
    font-size: var(--fs-heading);
    font-weight: var(--fw-strong);
  }
  @media (prefers-reduced-motion: reduce) {
    .notice {
      transition: none;
    }
  }
</style>
