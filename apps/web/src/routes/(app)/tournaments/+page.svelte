<script lang="ts">
  import { invalidate } from "$app/navigation";
  import Button from "@tetraboard/ui/Button";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Trophy from "@tetraboard/ui/Trophy";
  import GameArt from "#lib/lobby/GameArt.svelte";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import EmptyPanel from "#lib/shell/EmptyPanel.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import PlayerName from "#lib/tournaments/PlayerName.svelte";
  import TournamentCard from "#lib/tournaments/TournamentCard.svelte";
  import { startBoundaryRefresh } from "#lib/tournaments/boundary-refresh.ts";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  // 開いたままの一覧も、開始・受付の締め切り・終わりの時刻に読み直し、「次の大会」から「開催中」へ移す。
  $effect(() =>
    startBoundaryRefresh({
      boundaries: data.refreshAt,
      serverNow: data.now,
      refresh: () => invalidate("tournament:list"),
    }),
  );
  const filters = $derived(data.games.flatMap((id) => lobbyGame(id) ?? []));

  function href(game: string | null, count?: number) {
    const query = new URLSearchParams();
    if (game) query.set("game", game);
    if (count !== undefined) query.set("count", String(count));
    return query.size ? `/tournaments?${query}` : "/tournaments";
  }
</script>

<PageMeta
  title="大会 | TetraBoard"
  description="毎週土曜は四人将棋、日曜は四人リバーシの大会を開いています。予定と過去の結果を見られます。"
  noindex
/>

<main>
  <GreenBand compact>
    <div class="eyebrow">毎週 土曜は四人将棋、日曜は四人リバーシ</div>
    <h1>大会</h1>
    <div>20:00〜22:00</div>
  </GreenBand>

  <div class="body">
    {#if data.live.length}
      <section aria-labelledby="live">
        <h2 id="live">開催中</h2>
        <div class="cards">
          {#each data.live as event (event.number)}
            <TournamentCard {event} live />
          {/each}
        </div>
      </section>
    {/if}
    <section aria-labelledby="next">
      <h2 id="next">次の大会</h2>
      {#if data.upcoming.length}
        <div class="cards">
          {#each data.upcoming as event (event.number)}
            <TournamentCard {event} />
          {/each}
        </div>
      {:else}
        <EmptyPanel message="予定の大会はありません。" />
      {/if}
    </section>
    <section aria-labelledby="history">
      <h2 id="history">終わった大会</h2>
      <div class="filters" role="group" aria-label="ゲームで絞り込む">
        <ChoiceChip href={href(null)} pressed={data.game === null}>すべて</ChoiceChip>
        {#each filters as game (game.id)}
          <ChoiceChip href={href(game.id)} pressed={data.game === game.id}>{game.name}</ChoiceChip>
        {/each}
      </div>
      {#if data.history.length}
        <div class="history">
          {#each data.history as event (event.number)}
            {@const game = lobbyGame(event.gameId)}
            <a class="history-row" href={`/tournaments/${event.number}`}>
              <span class="art">
                {#if game}<GameArt game={game.id} />{/if}
              </span>
              <span class="caption">
                <strong>{event.title}</strong>
                <small>{event.date}{event.people === null ? "" : ` · ${event.people}人`}</small>
              </span>
              <span class="winner">
                {#if event.cancelled}
                  <small>中止</small>
                {:else if event.winner}
                  <Trophy />
                  <span class="winner-name"><PlayerName player={event.winner} /></span>
                  {#if event.otherWinners}<small>ほか {event.otherWinners} 人</small>{/if}
                {/if}
              </span>
              <span class="chevron" aria-hidden="true">›</span>
            </a>
          {/each}
        </div>
        {#if data.more !== null}
          <div class="more">
            <Button variant="ghost" href={href(data.game, data.more)}>もっと見る</Button>
          </div>
        {/if}
      {:else}
        <EmptyPanel message="終わった大会はありません。" />
      {/if}
    </section>
  </div>
</main>

<style>
  h1,
  h2 {
    margin: 0;
  }
  h1 {
    font-size: var(--fs-lobby-greeting);
  }
  h2 {
    font-size: var(--fs-lobby-title);
    margin-block-end: var(--s3);
  }
  small {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .eyebrow {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .body {
    display: grid;
    gap: var(--s5);
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s5) var(--s4) var(--s6);
  }
  .cards {
    display: grid;
    gap: var(--s2);
  }
  .history {
    overflow: hidden;
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  .history-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: "art caption chevron" "art winner chevron";
    align-items: center;
    gap: var(--s1) var(--s2);
    padding: var(--s2) var(--s3);
    color: inherit;
    text-decoration: none;
  }
  .history-row + .history-row {
    border-block-start: var(--bw) solid var(--c-border);
  }
  .history-row:focus-visible {
    outline-offset: calc(-1 * var(--bw-strong));
  }
  .art {
    grid-area: art;
    width: var(--app-avatar-size);
    overflow: hidden;
    border-radius: var(--r-chip);
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  .caption {
    grid-area: caption;
    display: grid;
    min-width: 0;
  }
  .winner {
    grid-area: winner;
    display: flex;
    align-items: center;
    gap: var(--s1);
    min-width: 0;
    --trophy-size: var(--fs-small);
    --fit-base: var(--fs-note);
    --tournament-avatar: var(--fs-count);
  }
  .winner:empty {
    display: none;
  }
  .history-row:has(.winner:empty) {
    grid-template-areas: "art caption chevron";
  }
  .winner-name {
    min-width: 0;
  }
  .winner small {
    flex: none;
  }
  .chevron {
    grid-area: chevron;
    color: var(--c-muted);
    font-size: var(--fs-lobby-title);
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1);
    margin-block-end: var(--s3);
    --choice-padding: var(--s2);
  }
  .more {
    display: grid;
    justify-items: center;
    margin-block-start: var(--s2);
  }
  @media (min-width: 1024px) {
    .cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .history-row,
    .history-row:has(.winner:empty) {
      grid-template-columns: auto minmax(0, 1fr) 12em auto;
      grid-template-areas: "art caption winner chevron";
    }
  }
  @media (hover: hover) and (pointer: fine) {
    .history-row:hover strong {
      text-decoration: underline;
    }
  }
</style>
