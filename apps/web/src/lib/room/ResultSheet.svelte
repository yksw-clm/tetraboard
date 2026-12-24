<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import PlayerMenu from "#lib/players/PlayerMenu.svelte";
  import Avatar from "@tetraboard/ui/Avatar";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import Button from "@tetraboard/ui/Button";
  import SeatBadge from "@tetraboard/ui/SeatBadge";
  import type { Snippet } from "svelte";
  import type { GameView } from "./game-view";
  import FitText from "@tetraboard/ui/FitText";
  import { MediaQuery } from "svelte/reactivity";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import { entryClosesAtFromEnd } from "@tetraboard/tournament";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import RatedMark from "@tetraboard/ui/RatedMark";
  import SeatRating from "#lib/replay/SeatRating.svelte";
  import type { ReplayRated } from "#lib/replay/record.ts";
  import RatedResult from "./RatedResult.svelte";
  import { ratedSeatResult, signedDelta } from "./rated-result";
  import { chairName, ROOM_CLOSED_TEXT, type Chair } from "./presentation";
  let {
    keyboard,
    closed = false,
    modal = true,
    outcome,
    reason,
    notice,
    draw,
    notes,
    stats,
    teams,
    chairs,
    badge,
    ownSeat,
    close,
    playerLinks,
    rated,
    replayRated,
    loginHref,
    tournament,
  }: {
    keyboard: boolean;
    /** ルームが閉じたか。真なら見出しの下に一文を出す。 */
    closed?: boolean;
    modal?: boolean;
    outcome: NonNullable<RoomSnapshot["outcome"]>;
    reason: string;
    notice?: Snippet;
    draw: boolean;
    notes: NonNullable<GameView["result"]>["notes"];
    stats?: NonNullable<GameView["result"]>["stats"];
    teams?: NonNullable<GameView["result"]>["teams"];
    chairs: readonly Chair[];
    badge?: Snippet<[seat: number]>;
    ownSeat: number | null;
    close: () => void;
    playerLinks?: "same-tab" | "new-tab";
    tournament?: RoomSnapshot["tournament"];
    replayRated?: ReplayRated;
    rated?: { gameId: string; info: NonNullable<RoomSnapshot["rated"]> };
    /** ゲストに出す「ログインして記録を残す」の行き先。 */
    loginHref?: string;
  } = $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  type Placement = NonNullable<RoomSnapshot["outcome"]>["placements"][number];
  const placements = $derived(outcome.placements.toSorted((a, b) => a.rank - b.rank));
  const own = $derived(placements.find(({ seat }) => seat === ownSeat));
  const groups = $derived.by(() => {
    const byTeam = new Map<number, Placement[]>();
    if (teams) {
      for (const placement of placements) {
        if (placement.team === undefined) continue;
        const members = byTeam.get(placement.team);
        if (members) members.push(placement);
        else byTeam.set(placement.team, [placement]);
      }
    }
    return byTeam;
  });
  const individual = $derived(
    groups.size ? placements.filter(({ team }) => team === undefined) : placements,
  );
  const twoPlayer = $derived(chairs.length === 2 && groups.size === 0);
  // 全員が同じ順位の引分だけ、見出しを順位でなく「引き分け」にする。同率 1 位が一部だけなら順位のまま。
  const everyoneDrew = $derived(
    draw && placements.length > 1 && placements.every(({ rank }) => rank === placements[0]?.rank),
  );
  const ownRating = $derived(ownSeat === null ? null : ratedSeatResult(rated?.info, ownSeat));
  const rematch = $derived(
    rated && ownSeat !== null ? `/games/${rated.gameId}?rated=1` : undefined,
  );
  const nextTournament = $derived(
    tournament && ownSeat !== null
      ? `/tournaments/next/${encodeURIComponent(tournament.tournamentId)}`
      : undefined,
  );
  const entryDeadline = $derived(tournament ? entryClosesAtFromEnd(tournament.endsAt) : null);
  let now = $state(Date.now());
  const entryClosed = $derived(entryDeadline !== null && now >= entryDeadline);
  $effect(() => {
    if (entryDeadline === null) return;
    const currentTime = Date.now();
    now = currentTime;
    if (currentTime >= entryDeadline) return;
    const timer = setTimeout(() => (now = Date.now()), entryDeadline - currentTime);
    return () => clearTimeout(timer);
  });
  const showDeltas = $derived(rated?.info.result?.excluded === false);

  function resultLabel(rank: number | undefined) {
    return draw ? "引き分け" : rank === 1 ? "勝ち" : "負け";
  }
</script>

{#snippet row({ seat, rank }: Placement, grouped: boolean)}
  {@const chair = chairs[seat]}
  {@const stat = stats?.get(seat)}
  {@const note = notes.get(seat)}
  {@const change = ratedSeatResult(rated?.info, seat)}
  {#if chair}
    {@const name = chairName(chair)}
    {@const premium = (chair?.kind === "self" || chair?.kind === "other") && chair.premium}
    <li class:mine={seat === ownSeat} class:tall={!!replayRated?.seats}>
      {#if !grouped && !twoPlayer}<b class:first={rank === 1}>{rank}</b>{/if}
      <div class="player-avatar">
        <Avatar
          ringSpace
          {premium}
          {...avatarImage(
            chair?.kind === "self" || chair?.kind === "other" ? chair.avatar : undefined,
          )}
          host={(chair.kind === "self" || chair.kind === "other") && chair.host}
          kind={chair.kind === "cpu" ? "cpu" : "human"}
        >
          {#if badge}<SeatBadge>{@render badge(seat)}</SeatBadge>{/if}
        </Avatar>
      </div>
      <div class="player-name">
        <FitText text={name} wrap={!!rated || !!replayRated?.seats} maxLines={2} />
        {#if chair.kind === "cpu" && !name.includes("CPU")}<span class="visually-hidden">
            （CPU）
          </span>{/if}
        <PremiumNameSuffix {premium} />
        {#if seat !== ownSeat && playerLinks && (chair.kind === "self" || chair.kind === "other") && chair.accountId && !chair.deleted && !chair.recordOnly}
          <PlayerMenu
            accountId={chair.accountId}
            name={chair.name}
            avatar={chair.avatar}
            {premium}
            handle={chair.handle}
            message={chair.message}
            newTab={playerLinks === "new-tab"}
            side="above"
          />
        {/if}
        {#if replayRated?.seats}<SeatRating rating={replayRated.seats[seat] ?? null} />{/if}
      </div>
      {#if stat !== undefined}<strong class="stat">{stat}</strong>{/if}
      {#if twoPlayer}
        {#if note}<span class="note">{note}</span>{/if}
        <span class="result" class:winner={!draw && rank === 1}>{resultLabel(rank)}</span>
      {:else}
        <span class="result">
          {note ?? (!grouped && (draw || rank === 1) ? resultLabel(rank) : "")}
        </span>
      {/if}
      {#if showDeltas && chair.kind !== "cpu" && change && !change.placement}
        <span class="delta" class:up={change.delta > 0}>{signedDelta(change.delta)}</span>
      {/if}
    </li>
  {/if}
{/snippet}

<Overlay
  dismissOnBackdrop={false}
  label="対局終了"
  {close}
  {modal}
  focusTarget={keyboard ? ".actions :is(a, button)" : ".result-content"}
>
  <section class="result-content" tabindex="-1">
    <h2 class:with-mark={!!replayRated}>
      対局終了{#if replayRated}<RatedMark />{/if}
    </h2>
    {#if closed}<p class="closed">{ROOM_CLOSED_TEXT}</p>{/if}
    {#if own}
      <div class="rank" class:winner={twoPlayer && !draw && own.rank === 1}>
        {#if twoPlayer || everyoneDrew || (own.team !== undefined && groups.has(own.team))}
          {resultLabel(own.rank)}
        {:else}
          {own.rank}<small>位</small>
        {/if}
      </div>
    {/if}
    {#if rated && ownRating}
      <RatedResult gameId={rated.gameId} result={ownRating} saved={rated.info.saved} />
    {/if}
    <p>{reason}</p>
    {#if replayRated?.excluded}<p>この対局はレートに入りませんでした</p>{/if}
    {@render notice?.()}
    {#each groups as [team, members] (team)}
      {@const info = teams?.get(team)}
      <ol>
        <li class="team" class:mine={own?.team === team}>
          <strong class="team-name">{info?.label ?? team} チーム</strong>
          {#if info?.stat !== undefined}<strong class="stat">{info.stat}</strong>{/if}
          <span class="result">{resultLabel(members[0]?.rank)}</span>
        </li>
        {#each members as member (member.seat)}
          {@render row(member, true)}
        {/each}
      </ol>
    {/each}
    {#if individual.length || !groups.size}
      <ol>
        {#each individual as placement (placement.seat)}
          {@render row(placement, false)}
        {/each}
      </ol>
    {/if}
    {#if nextTournament && entryClosed}
      <p>このあとは対局を始めません。指している対局が終わると、結果が決まります。</p>
    {/if}
    <SheetActions>
      <div class="actions" class:pair={!!(rematch || nextTournament)}>
        {#if nextTournament}
          <Button size="large" variant="primary" href={nextTournament}>
            {entryClosed ? "大会のページへ" : "次の対局へ"}
          </Button>
        {:else if rematch}<Button size="large" variant="primary" href={rematch}>
            もう一度マッチング
          </Button>{/if}
        <Button size="large" onclick={close}>閉じる</Button>
      </div>
      {#if loginHref}<a class="login" href={loginHref}>ログインして記録を残す</a>{/if}
    </SheetActions>
  </section>
</Overlay>

<style>
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  section {
    --result-row: 44px;
    --result-avatar: 28px;
    --result-rank: 44px;
    display: grid;
    --result-gap: var(--s3);
    gap: var(--result-gap);
  }
  .result-content:focus {
    outline: none;
  }
  h2,
  p {
    margin: 0;
    color: var(--c-muted);
  }
  h2 {
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .with-mark {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  p {
    font-size: var(--fs-note);
  }
  .closed {
    padding: var(--s2) var(--s3);
    border-radius: var(--r-chip);
    color: var(--c-text);
    background: var(--c-row);
  }
  .rank {
    font-size: var(--result-rank);
    font-weight: var(--fw-strong);
    line-height: 1;
  }
  .rank small {
    font-size: calc(var(--result-rank) / 2);
  }
  ol {
    display: grid;
    grid-template-columns: max-content max-content minmax(0, 1fr) repeat(4, max-content);
    list-style: none;
    margin: 0;
    padding: 0;
    background: var(--c-row);
    border-radius: var(--r-panel);
    --avatar-size: var(--result-avatar);
    --seat-badge-size: 16px;
    --column-space: 10px;
  }
  li {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    align-items: center;
    height: var(--result-row);
    padding: 0 var(--s3);
    border-bottom: var(--bw) solid var(--c-border);
  }
  li.tall {
    height: auto;
    min-height: var(--result-row);
    padding-block: var(--s1);
  }
  li:first-child {
    border-start-start-radius: inherit;
    border-start-end-radius: inherit;
  }
  li:last-child {
    border-bottom: 0;
    border-end-start-radius: inherit;
    border-end-end-radius: inherit;
  }
  li > span {
    color: var(--c-muted);
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  .player-avatar {
    grid-column: 2;
    display: flex;
    padding-inline-end: var(--s1);
  }
  .player-name {
    position: relative;
    grid-column: 3;
  }
  .stat {
    grid-column: 4;
    padding-left: var(--column-space);
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .note {
    grid-column: 5;
    padding-left: var(--column-space);
    text-align: right;
  }
  .result {
    grid-column: 6;
    text-align: right;
  }
  .result:not(:empty) {
    padding-left: var(--column-space);
  }
  .delta {
    grid-column: 7;
    min-width: 3.2em;
    padding-left: var(--column-space);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .delta.up {
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .team-name {
    grid-column: 1 / 4;
  }
  .mine {
    background: var(--c-own);
  }
  b {
    grid-column: 1;
    color: var(--c-muted);
    min-width: var(--s4);
    margin-right: var(--column-space);
  }
  .first,
  .rank.winner,
  .result.winner {
    color: var(--c-gold-text);
  }
  .result.winner {
    font-weight: var(--fw-strong);
  }
  .actions {
    display: grid;
  }
  .login {
    justify-self: center;
    margin-top: calc(-1 * var(--s1));
    padding: var(--s1) var(--s2);
    color: var(--c-accent-text);
    font-size: var(--fs-label);
    text-underline-offset: 3px;
  }
  .pair {
    grid-template-columns: 1fr 1fr;
    gap: var(--s2);
  }
</style>
