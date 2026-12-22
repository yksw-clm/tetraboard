<script lang="ts">
  import { placementGames } from "@tetraboard/rating/public";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import RankingRow from "#lib/rating/RankingRow.svelte";
  import EmptyPanel from "#lib/shell/EmptyPanel.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: Pick<PageProps, "data"> = $props();
  const ownEntry = $derived(data.viewer && "accountId" in data.viewer ? data.viewer : null);
  const outside = $derived(
    ownEntry && !data.top.some(({ accountId }) => accountId === ownEntry?.accountId),
  );
</script>

<PageMeta
  game={data.game}
  title={`${data.game.name}のレートランキング | TetraBoard`}
  description={`${data.game.name}のレート上位100人を掲載しています。`}
  noindex
/>

<main>
  <GreenBand compact>
    <span class="game-name">{data.game.name}</span>
    <h1>レートランキング</h1>
  </GreenBand>
  <div class="body">
    {#if data.openGames.length >= 2}
      <nav aria-label="ゲーム">
        {#each data.openGames as game (game.id)}
          <ChoiceChip href={`/games/${game.id}/ranking`} pressed={data.game.id === game.id}>
            {game.name}
          </ChoiceChip>
        {/each}
      </nav>
    {/if}
    {#if ownEntry && outside}
      <div class="card">
        <RankingRow entry={ownEntry} own />
      </div>
    {:else if data.viewer && "placement" in data.viewer}
      <p class="placement">
        認定中 {data.viewer.placement}/{placementGames}局。{placementGames}局で載ります。
      </p>
    {/if}
    <p class="note">認定の{placementGames}局を終えた人の上位100人です。</p>
    {#if data.top.length}
      <ol class="card" role="list" aria-label="上位100人">
        {#each data.top as entry (entry.accountId)}
          <li><RankingRow {entry} own={entry.accountId === ownEntry?.accountId} /></li>
        {/each}
      </ol>
    {:else}
      <EmptyPanel message="まだ載っている人はいません。" />
    {/if}
  </div>
</main>

<style>
  .game-name {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  h1 {
    margin: 0;
    font-size: var(--fs-lobby-title);
  }
  .body {
    max-width: var(--app-settings-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) var(--s8);
  }
  nav {
    display: flex;
    gap: var(--s2);
    overflow-x: auto;
    margin-bottom: var(--s4);
    padding: var(--bw-strong);
    margin-inline: calc(-1 * var(--bw-strong));
    scrollbar-width: none;
    --choice-padding: var(--s3);
  }
  .card {
    display: block;
    margin: 0;
    padding: 0;
    list-style: none;
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
    overflow: hidden;
  }
  li + li {
    border-top: var(--bw) solid var(--c-border);
  }
  .note {
    margin: 0 0 var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .card + .note,
  .placement + .note {
    margin-top: var(--s4);
  }
  .placement {
    margin: 0;
    padding: var(--s3) var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-own);
    font-size: var(--fs-note);
  }
</style>
