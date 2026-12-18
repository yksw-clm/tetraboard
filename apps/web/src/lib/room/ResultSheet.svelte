<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import DirectionBadge from "@tetraboard/ui/DirectionBadge";
  import FitText from "@tetraboard/ui/FitText";
  import Sheet from "@tetraboard/ui/Sheet";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import { chairName, type Chair } from "./presentation";
  let {
    outcome,
    reason,
    draw,
    reasons,
    chairs,
    directions,
    ownSeat,
    close,
    home,
  }: {
    outcome: NonNullable<RoomSnapshot["outcome"]>;
    reason: string;
    draw: boolean;
    reasons: ReadonlyMap<number, string>;
    chairs: readonly Chair[];
    directions: readonly (string | undefined)[];
    ownSeat: number | null;
    close: () => void;
    home: () => void;
  } = $props();
  const rank = $derived(outcome.placements.find(({ seat }) => seat === ownSeat)?.rank);
</script>

<Sheet label="対局終了" {close}>
  <section>
    <h2>対局終了</h2>
    {#if rank !== undefined}<div class="rank">{rank}<small>位</small></div>{/if}
    <p>{reason}</p>
    <ol>
      {#each outcome.placements.toSorted((a, b) => a.rank - b.rank) as { seat, rank } (seat)}
        {@const chair = chairs[seat]}
        {#if chair}
          <li class:mine={seat === ownSeat}>
            <b class:first={rank === 1}>{rank}</b>
            <Avatar kind={chair.kind === "cpu" ? "cpu" : "human"}>
              {#if directions[seat]}<DirectionBadge direction={directions[seat]} />{/if}
            </Avatar>
            <FitText text={chairName(chair)} />
            <span>
              {reasons.get(seat) ?? (draw ? "引き分け" : rank === 1 ? "勝ち" : "")}
            </span>
          </li>
        {/if}
      {/each}
    </ol>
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
    --badge-result: 13px;
    --badge-result-font: 9px;
    display: grid;
    gap: var(--s3);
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
    --badge-size: var(--badge-result);
    --badge-font: var(--badge-result-font);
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
