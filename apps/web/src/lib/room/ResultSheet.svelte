<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import SeatBadge from "@tetraboard/ui/SeatBadge";
  import type { Snippet } from "svelte";
  import type { GameView } from "./game-view";
  import FitText from "@tetraboard/ui/FitText";
  import Sheet from "@tetraboard/ui/Sheet";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import { chairName, type Chair } from "./presentation";
  let {
    keyboard,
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
  }: {
    keyboard: boolean;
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
  } = $props();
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
</script>

{#snippet row({ seat, rank }: Placement, grouped: boolean)}
  {@const chair = chairs[seat]}
  {@const stat = stats?.get(seat)}
  {#if chair}
    <li class:mine={seat === ownSeat}>
      {#if !grouped}<b class:first={rank === 1}>{rank}</b>{/if}
      <Avatar
        host={(chair.kind === "self" || chair.kind === "other") && chair.host}
        kind={chair.kind === "cpu" ? "cpu" : "human"}
      >
        {#if badge}<SeatBadge>{@render badge(seat)}</SeatBadge>{/if}
      </Avatar>
      <FitText text={chairName(chair)} />
      {#if stat !== undefined}<strong class="stat">{stat}</strong>{/if}
      <span>{notes.get(seat) ?? (draw ? "引き分け" : rank === 1 ? "勝ち" : "")}</span>
    </li>
  {/if}
{/snippet}

<Sheet label="対局終了" {close} focusTarget={keyboard ? ".actions button" : ".result-content"}>
  <section class="result-content" tabindex="-1">
    <h2>対局終了</h2>
    {#if own}
      <div class="rank">
        {#if own.team !== undefined && groups.has(own.team)}
          {draw ? "引き分け" : own.rank === 1 ? "勝ち" : "負け"}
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
          <strong>{info?.label ?? team} チーム</strong>
          {#if info?.stat !== undefined}<strong class="stat">{info.stat}</strong>{/if}
          <span>{draw ? "引き分け" : members[0]?.rank === 1 ? "勝ち" : "負け"}</span>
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
    <div class="actions">
      <Button size="large" onclick={close}>盤を見る</Button><Button
        size="large"
        variant="primary"
        onclick={home}
      >
        トップへ
      </Button>
    </div>
  </section>
</Sheet>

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
  .rank {
    font-size: var(--result-rank);
    font-weight: var(--fw-strong);
    line-height: 1;
  }
  .rank small {
    font-size: calc(var(--result-rank) / 2);
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    background: var(--c-row);
    border-radius: var(--r-panel);
    overflow: hidden;
    --avatar-size: var(--result-avatar);
    --seat-badge-size: 16px;
  }
  li {
    display: flex;
    align-items: center;
    height: var(--result-row);
    gap: 10px;
    padding: 0 var(--s3);
    border-bottom: var(--bw) solid var(--c-border);
  }
  li:last-child {
    border-bottom: 0;
  }
  li > span {
    color: var(--c-muted);
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  .stat {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .team > strong:first-child {
    flex: 1;
  }
  .mine {
    background: var(--c-own);
  }
  b {
    color: var(--c-muted);
    width: var(--s4);
  }
  .first {
    color: var(--c-gold-text);
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s2);
  }
</style>
