<script lang="ts">
  import { goto } from "$app/navigation";
  import { placementGames } from "@tetraboard/rating/public";
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Segmented from "@tetraboard/ui/Segmented";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import Button from "@tetraboard/ui/Button";
  import { lobbyGames } from "#lib/lobby/catalog.ts";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import { rankingHref, rankingKinds } from "#lib/rating/count-ranking.ts";
  import RankingTable from "#lib/rating/RankingTable.svelte";
  import EmptyPanel from "#lib/shell/EmptyPanel.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: Pick<PageProps, "data"> = $props();
  let gameSheet = $state(false);
  const options = $derived(
    rankingKinds(data.game).map((option) => ({
      ...option,
      href: rankingHref(data.game.id, option.value, data.period),
    })),
  );
  const current = $derived(options.find(({ value }) => value === data.type)!);
  const month = $derived(`${Number(data.month.slice(5))}月`);
  const monthly = $derived(data.period === "month");
  const title = $derived(
    data.type === "rating" ? "レート" : `${monthly ? month : "全期間"}の${current.label}`,
  );
  const caption = $derived(
    [
      data.type === "rating"
        ? `認定の${placementGames}局を終えた人`
        : monthly
          ? `${month}1日から`
          : "",
      data.game.seats === 4 ? "シングルス" : "",
      "上位100人",
    ]
      .filter(Boolean)
      .join("・"),
  );
  const periods = $derived([
    { value: "month", label: "今月", href: rankingHref(data.game.id, data.type, "month") },
    { value: "all", label: "全期間", href: rankingHref(data.game.id, data.type, "all") },
  ] as const);
  const noRecord = $derived(`${monthly ? "今月は" : ""}まだ${current.short}していません`);
  const join = $derived(
    data.type === "matches"
      ? "1局終えると載ります"
      : data.type === "knockouts"
        ? "1人撃破すると載ります"
        : `1回${current.short}すると載ります`,
  );
  function navigate(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    gameSheet = false;
    void goto(event.currentTarget.href, { replace: true, reset: false });
  }
</script>

<PageMeta
  game={data.game}
  title={`${data.game.name}のランキング | TetraBoard`}
  description={`${data.game.name}のランキングで上位100人を掲載しています。`}
  noindex
/>

<main>
  <GreenBand compact>
    <div class="band-a">
      <button
        class="game-switch"
        type="button"
        aria-haspopup="dialog"
        onclick={() => (gameSheet = true)}
      >
        {data.game.name}<span aria-hidden="true">▾</span>
      </button>
      <h1>ランキング</h1>
    </div>
  </GreenBand>
  <div class="body">
    <nav aria-label="ランキングの種類">
      <Segmented name="type" {options} value={data.type} onlink={navigate} />
    </nav>
    <div class="heading">
      <div class="titles">
        <h2>{title}</h2>
        <span class="caption">{caption}</span>
      </div>
      {#if data.type !== "rating"}
        <nav class="period" aria-label="期間">
          <Segmented name="period" options={periods} value={data.period} onlink={navigate} />
        </nav>
      {/if}
    </div>
    {#if data.viewer}
      {@const viewer = data.viewer}
      <section class="own-card" aria-label="自分の順位">
        {#if "placement" in viewer}
          <strong class="placement">認定中 {viewer.placement}/{placementGames}局</strong>
        {:else}
          {#if viewer.rank !== null}
            <strong class="own-rank">{viewer.rank}<small>位</small></strong>
          {:else}
            <strong class="own-rank none" aria-label="記録なし">記録<br />なし</strong>
          {/if}
          <span class="own-who">
            <span class="own-avatar">
              <Avatar
                ringSpace
                premium={viewer.player.premium}
                {...avatarImage(viewer.player.avatar)}
              />
            </span>
            <span class="own-text">
              <span class="own-name"><FitText text={viewer.player.name} wrap /></span>
              {#if data.type !== "rating"}
                <span class="own-next">
                  {#if viewer.next}
                    あと{viewer.next.gap}{current.unit}で{viewer.next.rank}位
                  {:else if viewer.rank !== null}
                    いちばん上です
                  {:else}
                    <span class="line">{noRecord}</span><span class="line">{join}</span>
                  {/if}
                </span>
              {/if}
            </span>
          </span>
          {#if viewer.rank !== null}
            <span class="own-value">
              <strong>{viewer.value}</strong>{#if current.unit}<small>{current.unit}</small>{/if}
            </span>
          {/if}
        {/if}
      </section>
    {/if}

    {#if data.top.length}
      <RankingTable
        rows={data.top}
        label={current.short}
        unit={current.unit}
        viewerId={data.accountId}
      />
      <p class="foot">
        {data.type === "rating"
          ? "同じレートは同じ順位です。"
          : "人どうしの対局、レート戦、大会を数えます。同じ数は同じ順位です。"}
      </p>
    {:else if data.type !== "rating" && monthly}
      <EmptyPanel
        message="今月はまだ、だれも載っていません。"
        note="人どうしの対局、レート戦、大会を終えると載ります。"
      />
      <a class="all-link" href={rankingHref(data.game.id, data.type, "all")} onclick={navigate}>
        全期間のランキングを見る ›
      </a>
    {:else}
      <EmptyPanel message="まだ載っている人はいません。" />
    {/if}
  </div>
</main>

{#if gameSheet}
  <Sheet label="ゲームを選ぶ" close={() => (gameSheet = false)}>
    <h2 class="sheet-title">ゲームを選ぶ</h2>
    <nav class="game-list" aria-label="ゲーム">
      {#each lobbyGames as game (game.id)}
        <a
          href={rankingHref(game.id, data.type, data.period)}
          aria-current={game.id === data.game.id ? "page" : undefined}
          onclick={navigate}
        >
          {game.name}
        </a>
      {/each}
    </nav>
    <SheetActions>
      <Button size="large" onclick={() => (gameSheet = false)}>閉じる</Button>
    </SheetActions>
  </Sheet>
{/if}

<style>
  .foot {
    margin: var(--s3) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .sheet-title {
    margin: 0 0 var(--s3);
    font-size: var(--fs-heading);
  }
  .band-a {
    display: grid;
    justify-items: start;
    gap: var(--bw-strong);
  }
  .game-switch {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    min-height: var(--control-sm);
    margin-inline-start: calc(-1 * var(--s2));
    padding: 0 var(--s2);
    border: 0;
    border-radius: var(--r-button);
    background: var(--c-lobby-band-pressed);
    color: var(--c-lobby-lime);
    font: inherit;
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
    cursor: pointer;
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
  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s3);
    margin: var(--s4) 0 var(--s3);
  }
  .titles {
    display: grid;
    min-width: 0;
  }
  h2 {
    margin: 0;
    font-size: var(--fs-heading);
    line-height: 1.3;
  }
  .caption {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .period {
    flex: none;
    width: calc(4 * var(--control-sm) + var(--s2));
  }
  .period :global(.segment-label) {
    font-size: var(--fs-note);
  }
  /* 自分の札: 表の行と違う形（大きい順位と、次の順位までの差）。 */
  .own-card {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s3);
    margin-bottom: var(--s3);
    padding: var(--s3) var(--s4);
    border: var(--bw) solid var(--c-accent);
    border-radius: var(--r-panel);
    background: var(--c-own);
  }
  .own-rank {
    min-inline-size: 3.2em;
    font-size: var(--fs-mypage-total);
    line-height: 1;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  .own-rank small,
  .own-value small {
    margin-inline-start: var(--bw);
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  .own-rank.none {
    color: var(--c-muted);
    font-size: var(--fs-small);
    line-height: 1.3;
  }
  .line {
    display: block;
  }
  .own-who {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-width: 0;
  }
  .own-avatar {
    display: flex;
    flex: none;
    --avatar-size: var(--lobby-room-avatar);
  }
  .own-text {
    display: grid;
    min-width: 0;
  }
  .own-name {
    font-weight: var(--fw-strong);
    line-height: 1.25;
  }
  .own-next {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .own-value strong {
    font-size: var(--fs-heading);
    font-variant-numeric: tabular-nums;
  }
  .placement {
    grid-column: 1 / -1;
  }
  .all-link {
    display: block;
    margin-top: var(--s3);
    text-align: center;
    color: var(--c-accent);
  }
  .game-list {
    display: grid;
    gap: var(--s2);
  }
  .game-list a {
    padding: var(--s2) var(--s3);
    border-radius: var(--r-button);
    background: var(--c-row);
    color: inherit;
    text-decoration: none;
  }
  .game-list a[aria-current] {
    background: var(--c-own);
    font-weight: var(--fw-strong);
  }
</style>
