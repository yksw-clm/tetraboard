<script lang="ts">
  import { avatarUrl } from "#lib/profile/avatars.ts";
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
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import { chairName, ROOM_CLOSED_TEXT, type Chair } from "./presentation";
  let {
    keyboard,
    closed = false,
    modal = true,
    outcome,
    reason,
    draw,
    notes,
    stats,
    teams,
    chairs,
    badge,
    ownSeat,
    close,
    home,
    rematch,
    playerLinks,
  }: {
    keyboard: boolean;
    /** ルームが閉じたか。真なら見出しの下に一文を出す。 */
    closed?: boolean;
    modal?: boolean;
    outcome: NonNullable<RoomSnapshot["outcome"]>;
    reason: string;
    draw: boolean;
    notes: NonNullable<GameView["result"]>["notes"];
    stats?: NonNullable<GameView["result"]>["stats"];
    teams?: NonNullable<GameView["result"]>["teams"];
    chairs: readonly Chair[];
    badge?: Snippet<[seat: number]>;
    ownSeat: number | null;
    close: () => void;
    home: () => void;
    rematch?: () => void;
    playerLinks?: "same-tab" | "new-tab";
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

  function resultLabel(rank: number | undefined) {
    return draw ? "引き分け" : rank === 1 ? "勝ち" : "負け";
  }
</script>

{#snippet row({ seat, rank }: Placement, grouped: boolean)}
  {@const chair = chairs[seat]}
  {@const stat = stats?.get(seat)}
  {@const note = notes.get(seat)}
  {#if chair}
    <li class:mine={seat === ownSeat}>
      {#if !grouped && !twoPlayer}<b class:first={rank === 1}>{rank}</b>{/if}
      <div class="player-avatar">
        <Avatar
          image={chair?.kind === "self" || chair?.kind === "other"
            ? avatarUrl(chair.avatar)
            : undefined}
          host={(chair.kind === "self" || chair.kind === "other") && chair.host}
          kind={chair.kind === "cpu" ? "cpu" : "human"}
        >
          {#if badge}<SeatBadge>{@render badge(seat)}</SeatBadge>{/if}
        </Avatar>
      </div>
      <div class="player-name">
        <FitText text={chairName(chair)} />
        {#if seat !== ownSeat && playerLinks && (chair.kind === "self" || chair.kind === "other") && chair.accountId && !chair.deleted}
          <PlayerMenu
            accountId={chair.accountId}
            name={chair.name}
            avatar={chair.avatar}
            handle={chair.handle}
            newTab={playerLinks === "new-tab"}
            side="above"
          />
        {/if}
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
    </li>
  {/if}
{/snippet}

<Overlay
  label="対局終了"
  {close}
  {modal}
  focusTarget={keyboard ? ".actions button" : ".result-content"}
>
  <section class="result-content" tabindex="-1">
    <h2>対局終了</h2>
    {#if closed}<p class="closed">{ROOM_CLOSED_TEXT}</p>{/if}
    {#if own}
      <div class="rank" class:winner={twoPlayer && !draw && own.rank === 1}>
        {#if twoPlayer || (own.team !== undefined && groups.has(own.team))}
          {resultLabel(own.rank)}
        {:else}
          {own.rank}<small>位</small>
        {/if}
      </div>
    {/if}
    <p>{reason}</p>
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
    <SheetActions>
      <div class="actions">
        {#if rematch}
          <div class="rematch">
            <Button size="large" variant="primary" onclick={rematch}>もう一局</Button>
          </div>
        {/if}
        <Button size="large" onclick={close}>盤を見る</Button>
        <Button size="large" variant="primary" onclick={home}>ロビーへ</Button>
      </div>
    </SheetActions>
  </section>
</Overlay>

<style>
  section {
    --result-row: 44px;
    --result-avatar: 28px;
    --result-rank: 44px;
    display: grid;
    gap: var(--s3);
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
    grid-template-columns: max-content max-content minmax(0, 1fr) repeat(3, max-content);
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
    padding-right: var(--column-space);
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
  .rematch {
    grid-column: 1 / -1;
    display: grid;
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s2);
  }
</style>
