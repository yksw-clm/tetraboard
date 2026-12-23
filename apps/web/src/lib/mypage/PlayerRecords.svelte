<script lang="ts">
  import type { TacticId } from "@tetraboard/four-shogi/tactics-table";
  import type { BadgeShow } from "#lib/badges/catalog.ts";
  import Button from "@tetraboard/ui/Button";
  import RecentMatchCard from "./RecentMatchCard.svelte";
  import StatsCard from "./StatsCard.svelte";
  import type { MatchPage, MypageData } from "./records";

  let {
    showStandings = true,
    badges = "earned",
    matchesUrl,
    mypage,
    statsEntry,
    usedTactics,
    now,
  }: {
    showStandings?: boolean;
    badges?: BadgeShow;
    matchesUrl: string;
    mypage: MypageData;
    usedTactics?: readonly TacticId[] | undefined;
    statsEntry?: boolean | undefined;
    now: number;
  } = $props();

  let pages = $state<MatchPage[]>([]);
  let busy = $state(false);
  let loadError = $state("");
  const matches = $derived([mypage.recent, ...pages].flatMap((chunk) => chunk.matches));
  const before = $derived((pages.at(-1) ?? mypage.recent).before);

  async function more() {
    if (busy || !before) return;
    busy = true;
    loadError = "";
    try {
      const response = await fetch(`${matchesUrl}?before=${encodeURIComponent(before)}`);
      if (!response.ok) throw new Error("対局の読み込みに失敗しました");
      const next: MatchPage = await response.json();
      pages.push(next);
    } catch {
      loadError = "対局を読み込めませんでした。";
    } finally {
      busy = false;
    }
  }
</script>

{#snippet empty()}
  <div class="empty">
    <p>まだ対局がありません。</p>
    <Button href="/" variant="primary">ロビーへ</Button>
  </div>
{/snippet}

<div class="columns">
  <section aria-labelledby="standings">
    <h2 id="standings">戦績</h2>
    {#if !showStandings}
      {@render empty()}
    {:else}
      <StatsCard
        {statsEntry}
        {usedTactics}
        {badges}
        standings={mypage.standings}
        ratings={mypage.ratings}
        trends={mypage.trends}
        tournamentWins={mypage.tournamentWins}
        knockouts={mypage.knockouts}
        tournaments={mypage.tournaments}
      />
    {/if}
  </section>
  <section aria-labelledby="recent-matches">
    <h2 id="recent-matches">最近の対局</h2>
    {#if matches.length === 0}
      {@render empty()}
    {:else}
      <ul role="list">
        {#each matches as match (match.publicId)}
          <li><RecentMatchCard {match} {now} /></li>
        {/each}
      </ul>
      {#if loadError}<p class="error" role="alert">{loadError}</p>{/if}
      {#if before}
        <div class="more"><Button disabled={busy} onclick={more}>もっと見る</Button></div>
      {/if}
    {/if}
  </section>
</div>

<style>
  .columns {
    display: grid;
    grid-template-columns: var(--mypage-columns);
    gap: var(--mypage-column-gap);
    align-items: start;
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s5) var(--s4) var(--s8);
  }
  section {
    min-width: 0;
  }
  h2 {
    margin: 0 0 var(--s3);
    font-size: var(--fs-lobby-title);
  }
  ul {
    display: grid;
    gap: var(--s2);
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .empty {
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
    font-size: var(--fs-note);
  }
  .empty p {
    margin: 0 0 var(--s2);
    color: var(--c-muted);
  }
  .more {
    display: flex;
    justify-content: center;
    margin-top: var(--s3);
  }
  .error {
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
</style>
