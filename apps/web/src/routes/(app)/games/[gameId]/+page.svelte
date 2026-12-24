<script lang="ts">
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import { rulesPath } from "#lib/how-to-play/paths.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import EmptyPanel from "#lib/shell/EmptyPanel.svelte";
  import OfficialX from "#lib/shell/OfficialX.svelte";
  import { lobbyMeta } from "#lib/shell/page-meta.ts";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Button from "@tetraboard/ui/Button";
  import PracticeSheet from "#lib/practice/PracticeSheet.svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import RatedSheet from "#lib/rated/RatedSheet.svelte";
  import RatingBadge from "#lib/rated/RatingBadge.svelte";
  import { onMount } from "svelte";
  import { openedByKeyboard } from "@tetraboard/ui/keyboard";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import CreateRoom from "#lib/lobby/CreateRoom.svelte";
  import GameMatchList from "#lib/records/GameMatchList.svelte";
  import GameArt from "#lib/lobby/GameArt.svelte";
  import GameIntro from "#lib/lobby/GameIntro.svelte";
  import RoomList from "#lib/lobby/RoomList.svelte";
  import RankingLink from "#lib/lobby/RankingLink.svelte";
  import GameTournamentLink from "#lib/tournaments/GameTournamentLink.svelte";
  import { createEntryClock } from "#lib/tournaments/entry-clock.svelte.ts";
  import type { lobbySettings } from "#lib/lobby/catalog.ts";
  import { createRoom } from "#lib/lobby/create-room.ts";
  import { refreshOpenRooms } from "#lib/lobby/refresh-open-rooms.ts";
  import { defaultRoomName } from "#lib/lobby/room-name.ts";
  import { withoutLeftRooms } from "#lib/lobby/open-rooms.ts";
  import type { PageProps } from "./$types";

  const suspensionNotice = useSuspensionNotice();
  let { data }: Pick<PageProps, "data"> = $props();
  const game = $derived(data.game);
  const tournamentClock = createEntryClock(
    () => data.tournament?.events ?? [],
    () => data.now,
  );
  const tournamentLive = $derived(
    tournamentClock.entry !== null && tournamentClock.entry.phase !== "upcoming",
  );
  onMount(refreshOpenRooms);
  const filters = [
    { id: "all", label: "すべて" },
    { id: "open", label: "募集中" },
    { id: "playing", label: "対局中" },
  ] as const;
  let filter = $state<(typeof filters)[number]["id"]>("all");
  let practice = $state<{ keyboard: boolean }>();
  let creation = $state<{ keyboard: boolean }>();
  let rated = $state<{ gameId: string; keyboard: boolean; again: boolean }>();
  const ratedBlocked = "いまはレート戦を探せません";
  let busy = $state(false);
  const rooms = $derived(
    withoutLeftRooms(data.rooms).filter(
      (room) =>
        filter === "all" ||
        (filter === "open" && room.status === "waiting" && room.openSeats > 0) ||
        (filter === "playing" && room.status === "playing"),
    ),
  );
  async function open(event: MouseEvent) {
    const keyboard = openedByKeyboard(event);
    if (await suspensionNotice?.block("いまはルームを作れません")) return;
    creation = { keyboard };
  }

  async function openRated(keyboard: boolean, again = false) {
    const gameId = game.id;
    if (await suspensionNotice?.block(ratedBlocked)) return;
    if (game.id === gameId && data.ratedOpen) rated = { gameId, keyboard, again };
  }

  $effect(() => {
    if (rated && (rated.gameId !== game.id || !data.ratedOpen)) rated = undefined;
  });

  $effect(() => {
    const current = page.shallow?.url ?? page.url;
    const again = current?.searchParams.get("again") === "1";
    if (!current || (!again && current.searchParams.get("rated") !== "1")) return;
    const url = new URL(current.href);
    url.searchParams.delete("rated");
    url.searchParams.delete("again");
    void goto(url, { state: page.state, shallow: true, replace: true });
    if (data.ratedOpen) void openRated(false, again);
  });

  async function create(settings: ReturnType<typeof lobbySettings>, name: string) {
    if (busy) return;
    busy = true;
    try {
      if (await suspensionNotice?.block("いまはルームを作れません")) {
        creation = undefined;
        return;
      }
      const result = await createRoom(data.account, { gameId: game.id, settings, name });
      if (result === "account_suspended") {
        creation = undefined;
        if (!suspensionNotice) throw new Error("account_suspended");
        suspensionNotice.rejected("いまはルームを作れません");
      } else return result;
    } finally {
      busy = false;
    }
  }
</script>

<PageMeta {...lobbyMeta(game)} />

<main>
  <GreenBand>
    <div class="hero-body">
      <div class="art"><GameArt game={game.id} /></div>
      <div>
        <span>{game.seats}人・{game.modes.map((mode) => modeLabels[mode]).join("／")}</span>
        <h1>{game.name}</h1>
        <a class="rules-link" href={rulesPath(game.id)}>
          ルールと遊び方 <span aria-hidden="true">›</span>
        </a>
      </div>
      <div class="actions" class:rated-open={data.ratedOpen}>
        {#if game.canAddCpu}
          <Button
            size="large"
            variant="band-primary"
            class="practice-action"
            aria-haspopup="dialog"
            onclick={(event: MouseEvent) => (practice = { keyboard: openedByKeyboard(event) })}
          >
            CPU と練習
          </Button>
        {/if}
        <Button variant="band" size="large" aria-haspopup="dialog" onclick={open}>
          ルームを作る
        </Button>
        {#if data.ratedOpen}
          <Button
            variant="band"
            size="large"
            class="rated-action"
            aria-haspopup="dialog"
            onclick={(event: MouseEvent) => openRated(openedByKeyboard(event))}
          >
            レート戦
            {#if data.account.state === "member"}<RatingBadge rating={data.ownRating} pill />{/if}
          </Button>
        {/if}
      </div>
    </div>
  </GreenBand>
  <div class="ranking">
    {#snippet tournament()}
      {#if data.tournament}
        <GameTournamentLink
          gameId={game.id}
          weekly={data.tournament.weekly}
          champions={data.tournament.champions}
          entry={tournamentClock.entry}
          now={tournamentClock.now}
        />
      {/if}
    {/snippet}
    <!-- 開催中と結果待ちの大会は、ランキングより上に出す（ADR 0209）。 -->
    {#if tournamentLive}{@render tournament()}{/if}
    <RankingLink
      gameId={game.id}
      leader={data.leader}
      winLabel={game.seats === 4 ? "優勝" : "勝利"}
    />
    {#if !tournamentLive}{@render tournament()}{/if}
  </div>
  <section aria-labelledby="public-rooms">
    <div class="heading">
      <h2 id="public-rooms">公開ルーム</h2>
      <span>{rooms.length}件</span>
    </div>
    {#if data.rooms.length || filter !== "all"}
      <div class="filters" role="group" aria-label="状態で絞り込む">
        {#each filters as { id, label } (id)}
          <ChoiceChip check pressed={filter === id} onclick={() => (filter = id)}>
            {label}
          </ChoiceChip>
        {/each}
      </div>
    {/if}
    {#if rooms.length}
      <RoomList {rooms} account={data.account} />
    {:else}
      <EmptyPanel
        message="いま公開されているルームはありません。"
        note="ルームを作ると、ここに出ます。"
      />
    {/if}
  </section>
  {#if data.recent.matches.length}
    <section aria-labelledby="recent-matches">
      <div class="heading">
        <h2 id="recent-matches">最近の対局</h2>
        {#if data.recent.before}
          <a class="matches-link" href={`/games/${game.id}/matches`}>もっと見る ›</a>
        {/if}
      </div>
      <GameMatchList matches={data.recent.matches} now={data.now} />
    </section>
  {/if}
  <GameIntro intro={data.intro} />
  <div class="official"><OfficialX /></div>
</main>

{#if practice}
  <PracticeSheet {game} keyboard={practice.keyboard} close={() => (practice = undefined)} />
{/if}

{#if creation}
  <CreateRoom
    {game}
    initialName={data.account.state === "none"
      ? defaultRoomName("ゲスト", game.name)
      : defaultRoomName(data.account.profile.name, game.name)}
    keyboard={creation.keyboard}
    {busy}
    close={() => (creation = undefined)}
    {create}
  />
{/if}

{#if rated?.gameId === game.id && data.ratedOpen}
  <RatedSheet
    {game}
    account={data.account}
    rating={data.ownRating}
    keyboard={rated.keyboard}
    again={rated.again}
    close={() => (rated = undefined)}
    suspended={() => suspensionNotice?.rejected(ratedBlocked)}
  />
{/if}

<style>
  section,
  .ranking,
  .official {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
  }
  .ranking {
    display: grid;
    gap: var(--s3);
    padding: var(--s4) var(--s4) 0;
  }
  .hero-body {
    display: grid;
    grid-template-columns: var(--lobby-resume-art) minmax(0, 1fr);
    align-items: center;
    gap: var(--s4);
  }
  .rules-link {
    display: inline-block;
    color: inherit;
    font-weight: var(--fw-ui);
    margin-block-start: var(--s1);
  }
  .hero-body > div > span {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .art {
    overflow: hidden;
    border-radius: var(--r-button);
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  h1,
  h2 {
    margin: 0;
    font-size: var(--fs-lobby-title);
  }
  h1 {
    font-size: var(--fs-lobby-greeting);
  }
  .actions {
    grid-column: 1 / -1;
    display: grid;
    gap: var(--s2);
  }
  .actions :global(.rated-action) {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    align-content: center;
    column-gap: var(--s2);
    padding-inline: var(--s1);
  }
  @media (max-width: 1023px) {
    .actions.rated-open {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .actions :global(.practice-action) {
      grid-column: 1 / -1;
    }
  }
  @media (min-width: 1024px) {
    .hero-body {
      grid-template-columns: var(--lobby-resume-art) minmax(0, 1fr) var(--lobby-resume-actions);
    }
    .actions {
      grid-column: auto;
    }
  }
  section {
    padding: var(--s5) var(--s4) var(--s6);
  }
  .official {
    padding: var(--s3) var(--s4) var(--s5);
    text-align: center;
  }
  .heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: var(--s3);
  }
  .heading span {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .matches-link {
    color: var(--c-accent-text);
    font-size: var(--fs-note);
    font-weight: var(--fw-ui);
  }
  .filters {
    display: flex;
    gap: var(--s2);
    margin-bottom: var(--s4);
  }
</style>
