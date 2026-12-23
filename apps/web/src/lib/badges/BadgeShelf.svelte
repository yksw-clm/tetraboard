<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import Badge from "./Badge.svelte";
  import BadgeDetail from "./BadgeDetail.svelte";
  import {
    badgeProgress,
    type BadgeData,
    type BadgeGameId,
    type BadgeKind,
    type BadgeShow,
  } from "./catalog.ts";

  let {
    gameId,
    standings,
    knockouts,
    tournaments,
    show,
  }: BadgeData & {
    gameId: BadgeGameId;
    show: BadgeShow;
  } = $props();

  let openKind = $state<BadgeKind>();
  const gameName = $derived(lobbyGame(gameId)?.name);
  const progress = $derived(badgeProgress(gameId, { standings, knockouts, tournaments }));
  const earned = $derived(progress.filter(({ tier }) => tier > 0));
  const visible = $derived(show === "progress" ? progress : earned);
  const detail = $derived(visible.find(({ def }) => def.kind === openKind));
</script>

{#if visible.length}
  <section aria-label="バッジ">
    <div class="heading">
      <h4>バッジ</h4>
      {#if show === "progress"}<span>{earned.length}/{progress.length}</span>{/if}
    </div>
    <div class="badges" style:--columns={visible.length}>
      {#each visible as { def, count, tier, next } (def.kind)}
        {@const formatted = count.toLocaleString("ja-JP")}
        {@const target = show === "progress" && next !== null ? next.toLocaleString("ja-JP") : null}
        <button
          type="button"
          aria-label={`${gameName} ${def.name} ${tier ? `星${tier}` : "未獲得"} ${tier === 3 ? "累計" : ""}${formatted}${def.unit}${target === null ? "" : ` 次は${target}${def.unit}`}`}
          onclick={() => (openKind = def.kind)}
        >
          <Badge {gameId} kind={def.kind} {count} {tier} size={56} />
          <span class="name"><FitText text={def.name} wrap /></span>
          <span class="count">
            <FitText
              text={`${tier === 3 ? "累計 " : ""}${formatted}${target === null ? "" : `/${target}`}${def.unit}`}
            />
          </span>
        </button>
      {/each}
    </div>
  </section>
{/if}

{#if detail}
  <BadgeDetail {gameId} badge={detail} {show} close={() => (openKind = undefined)} />
{/if}

<style>
  section {
    margin-top: var(--s3);
    padding-top: var(--s3);
    border-top: var(--bw) solid var(--c-border);
  }
  .heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  h4 {
    margin: 0;
    color: var(--c-text);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .badges {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, 20%));
  }
  button {
    display: grid;
    min-width: 0;
    justify-items: center;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s1);
    padding: var(--s1) calc(var(--s1) / 2);
    border: 0;
    border-radius: var(--r-chip);
    background: transparent;
    color: var(--c-text);
    font: inherit;
    cursor: pointer;
  }
  button:hover {
    background: var(--c-row);
  }
  button:focus-visible {
    outline: var(--bw-strong) solid var(--c-accent);
  }
  .name {
    min-width: 0;
    width: 100%;
    --fit-base: var(--fs-body);
  }
  .count {
    min-width: 0;
    width: 100%;
    --fit-base: var(--fs-compact);
    --fit-weight: var(--fw-text);
    color: var(--c-muted);
  }
</style>
