<script lang="ts">
  import { page } from "$app/state";
  import { PLACE_UNITS } from "@tetraboard/tournament";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Trophy from "@tetraboard/ui/Trophy";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import EmptyPanel from "#lib/shell/EmptyPanel.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import MyResult from "#lib/tournaments/MyResult.svelte";
  import PlayerName from "#lib/tournaments/PlayerName.svelte";
  import Standings from "#lib/tournaments/Standings.svelte";
  import TournamentCard from "#lib/tournaments/TournamentCard.svelte";
  import TournamentPush from "#lib/tournaments/TournamentPush.svelte";
  import { pointsLabel } from "#lib/tournaments/display.ts";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const TournamentPlay = $derived(data.TournamentPlay);
  const event = $derived(data.event);
  const game = $derived(lobbyGame(event.gameId));
  const current = $derived(data.version === "current" ? data.event : null);
  const legacy = $derived(data.version === "legacy" ? data : null);
  const champions = $derived(legacy?.standings.filter((row) => row.rank === 1) ?? []);
  const own = $derived(legacy?.standings.find((row) => row.own));
  const eyebrow = $derived.by(() => {
    const name = game?.name ?? event.gameId;
    if (!current) return name;
    const kind =
      current.kind === "special"
        ? "特別な回"
        : `毎週${current.gameId === "four-shogi" ? "土" : "日"}曜`;
    return `${name} · ${kind}`;
  });
  const datedTitle = $derived(`${event.title}（${event.date}）`);
  const description = $derived.by(() => {
    switch (current?.status) {
      case "cancelled":
        return `${datedTitle}は中止になりました。`;
      case "running":
        return `${datedTitle}を開催中です。`;
      case "closing":
        return `${datedTitle}は結果待ちです。`;
      case "upcoming":
        return `${datedTitle}の予定です。`;
      default:
        return `${datedTitle}の結果です。`;
    }
  });
</script>

<PageMeta title={`${event.title} | TetraBoard`} {description} {game} noindex />

{#snippet scoring()}
  <div class="scoring">
    <div class="points">
      {#each PLACE_UNITS as units, index (units)}
        <div>
          <span>{index + 1}位</span>
          <div><strong>{pointsLabel(units)}</strong><small>点</small></div>
        </div>
      {/each}
    </div>
    <p>投了・時間切れ・切断で 4 位になった局は 0 点。</p>
  </div>
{/snippet}

<main>
  <GreenBand>
    <div class="hero">
      <div class="eyebrow">
        {eyebrow}
      </div>
      <h1>{event.title}</h1>
      {#if current}
        {#if current.clock}<p class="clock"><span>持ち時間</span>{current.clock}</p>{/if}
        {#if current.status === "running"}
          <p>開催中 · {current.end}まで</p>
        {:else if current.status === "closing"}
          <p>結果待ち</p>
        {:else if current.status === "cancelled"}
          <p>{current.date} · 中止</p>
        {:else}
          <p>
            {current.date}
            {current.start}〜{current.end}{current.status === "finished" ? " · 終了" : ""}
          </p>
          {#if current.countdown}<p class="countdown">{current.countdown}</p>{/if}
          {#if current.status === "upcoming" && data.vapidPublicKey && (current.gameId === "four-shogi" || current.gameId === "four-reversi")}
            {#key data.vapidPublicKey}
              <TournamentPush
                game={current.gameId}
                publicKey={data.vapidPublicKey}
                special={current.kind === "special"}
                canSave={data.account.state !== "none"}
                loginUrl={`/login?returnTo=${encodeURIComponent(page.url.pathname + page.url.search)}`}
              />
            {/key}
          {/if}
        {/if}
      {:else if legacy}
        <p>
          {legacy.event.date}{legacy.event.time ? ` ${legacy.event.time}` : ""} · {legacy.standings
            .length}人が参加
        </p>
        {#each champions as champion (champion.key)}
          <div class="champion">
            <Trophy /><strong>優勝</strong>
            <span class="champion-name"><PlayerName player={champion.player} /></span>
            <span class="champion-score">{pointsLabel(champion.units)}点 · {champion.games}局</span>
          </div>
        {/each}
      {/if}
    </div>
    {#if TournamentPlay && data.version === "current" && data.entryClosesAt !== null}
      <div class="tournament-play">
        {#key data.event.number}
          <TournamentPlay
            number={data.event.number}
            account={data.account}
            entryClosesAt={data.entryClosesAt}
            suspended={data.suspended}
          />
        {/key}
      </div>
    {/if}
  </GreenBand>

  <div class="body">
    {#if legacy}
      {#if own}
        <MyResult
          player={own.player}
          rank={own.rank}
          people={legacy.standings.length}
          units={own.units}
          games={own.games}
          guest={legacy.guest}
        />
      {/if}
      <div class="columns">
        <section aria-labelledby="final">
          <div class="heading">
            <h2 id="final">最終順位</h2>
            {#if legacy.standings.length}<span>{legacy.standings.length}人</span>{/if}
          </div>
          {#if legacy.standings.length}
            <Standings rows={legacy.standings} gameId={event.gameId} />
          {:else}
            <EmptyPanel message="参加した人はいませんでした。" />
          {/if}
        </section>
        {#if data.next}<TournamentCard event={data.next} next />{/if}
      </div>
    {:else if current?.status === "cancelled"}
      <EmptyPanel message="この回は中止になりました。" />
      {#if data.next}<TournamentCard event={data.next} next />{/if}
    {:else if current}
      <div class="columns">
        <section class="copy" aria-labelledby="how">
          <h2 id="how">進め方</h2>
          <p>エントリーはいりません。ゲストも参加できます。</p>
          <p>
            5分ごとに、待っている人で対局を始めます。4人そろえばすぐ始まり、足りない席には近い強さの
            CPU が入ります。
          </p>
          <p>
            {current.lastStart} までに始まった対局は、最後まで指して点になります。大会の対局ではレートは動きません。
          </p>
        </section>
        {#if current.status === "finished"}
          <details class="card"><summary>点の決まり</summary>{@render scoring()}</details>
        {:else}
          <section aria-labelledby="scoring">
            <h2 id="scoring">点の決まり</h2>
            <div class="card">{@render scoring()}</div>
          </section>
        {/if}
      </div>
      {#if data.boardTopic}
        <a class="board-link" href={`/board/${data.boardTopic}`}>大会の話題へ ›</a>
      {/if}
    {/if}
  </div>
</main>

<style>
  .board-link {
    display: inline-flex;
    width: fit-content;
    align-items: center;
    min-height: var(--board-touch);
    color: var(--c-accent-text);
    font-size: var(--fs-note);
  }
  h1,
  h2,
  p {
    margin: 0;
  }
  h1 {
    font-size: var(--fs-lobby-greeting);
  }
  h2 {
    font-size: var(--fs-lobby-title);
    margin-block-end: var(--s3);
  }
  .hero {
    display: grid;
    gap: var(--s1);
  }
  .eyebrow {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .clock,
  .champion {
    border: var(--bw) solid var(--c-lobby-panel-border);
    background: var(--c-lobby-panel);
  }
  .clock {
    display: inline-flex;
    justify-self: start;
    align-items: baseline;
    gap: var(--s2);
    margin: var(--s1) 0 var(--s2);
    padding: var(--s1) var(--s3);
    border-radius: var(--r-pill);
    font-weight: var(--fw-strong);
    font-size: var(--fs-note);
  }
  .clock span {
    color: var(--c-lobby-lime);
    font-size: var(--fs-small);
  }
  .countdown {
    margin-block-start: var(--s1);
    font-size: var(--fs-note);
    color: color-mix(in srgb, var(--c-surface) 80%, transparent);
  }
  .champion {
    display: flex;
    align-items: center;
    gap: var(--s2);
    margin-block-start: var(--s2);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-panel);
    --trophy-size: var(--fs-lobby-title);
  }
  .champion-name {
    min-width: 0;
    flex: 1;
    font-weight: var(--fw-strong);
    --tournament-avatar: var(--app-avatar-large);
    --fit-base: var(--fs-heading);
  }
  .champion-score {
    flex: none;
    font-size: var(--fs-note);
  }
  .body {
    display: grid;
    gap: var(--s5);
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s5) var(--s4) var(--s6);
  }
  .heading {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    color: var(--c-muted);
  }
  .heading h2 {
    color: var(--c-text);
  }
  .columns,
  .copy,
  .scoring {
    display: grid;
    align-content: start;
    gap: var(--s2);
  }
  .columns {
    gap: var(--s5);
    align-items: start;
  }
  .copy h2 {
    margin-block-end: var(--s1);
  }
  .card {
    padding: var(--s3);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  summary {
    cursor: pointer;
    font-weight: var(--fw-strong);
  }
  details .scoring {
    margin-block-start: var(--s2);
  }
  .points {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--s1);
    text-align: center;
  }
  .points > div {
    padding: var(--s2) var(--s1);
    border-radius: var(--r-chip);
    background: var(--c-note-bg);
  }
  .points strong {
    font-size: var(--fs-lobby-title);
  }
  .points :is(span, small) {
    font-size: var(--fs-small);
  }
  /* 開催中は、帯の右の列（スマホは下）に待つカードを置く（ADR 0199）。 */
  main :global(.body:has(> .tournament-play)) {
    display: grid;
    align-items: start;
    gap: var(--s3);
  }
  @media (min-width: 1024px) {
    main :global(.body:has(> .tournament-play)) {
      grid-template-columns: minmax(0, 1fr) var(--lobby-resume-actions);
      gap: var(--s5);
    }
    .columns {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .champion {
      width: fit-content;
      min-width: var(--lobby-resume-actions);
    }
  }
</style>
