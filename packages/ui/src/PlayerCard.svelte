<script lang="ts">
  import Avatar from "./Avatar.svelte";
  import type { Snippet } from "svelte";
  import SeatBadge from "./SeatBadge.svelte";
  import FitText from "./FitText.svelte";
  let {
    name,
    image,
    cpu,
    badge,
    note,
    clock,
    low,
    turn,
    elimination,
    empty,
    host,
    mine,
    connection,
  }: {
    image?: string;
    name?: string;
    cpu?: string;
    badge?: Snippet;
    note?: string;
    clock?: string;
    low?: boolean;
    turn?: boolean;
    elimination?: string;
    empty?: boolean;
    host?: boolean;
    mine?: boolean;
    connection?: "online" | "offline";
  } = $props();
</script>

<div
  class="card"
  class:turn={turn && !elimination}
  class:eliminated={!!elimination}
  class:empty
  class:mine
>
  {#if name}
    <Avatar {image} {host} {connection} kind={cpu ? "cpu" : empty ? "empty" : "human"}>
      {#if badge}<SeatBadge>{@render badge()}</SeatBadge>{/if}
    </Avatar>
    <div class="info">
      <div class="name">
        <FitText text={name} />
        {#if cpu}<span class="chip level">{cpu}</span>{/if}
      </div>
      {#if clock || turn || elimination || note}
        <div class="line">
          {#if elimination}<span class="chip reason">{elimination}</span>{:else if note}<span
              class="chip note"
            >
              {note}
            </span>{:else if turn}<span class="chip"> 手番 </span>{/if}
          {#if clock}<span class="clock" class:low><FitText text={clock} /></span>{/if}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .card {
    --card-bg: var(--c-surface);
    display: flex;
    align-items: center;
    gap: 10px;
    padding: var(--s1) var(--s3) var(--s1) 6px;
    height: 100%;
    background: var(--card-bg);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  .card.turn {
    border-color: var(--c-accent);
    box-shadow:
      0 0 0 var(--bw) var(--c-accent),
      var(--shadow-panel);
  }
  .mine {
    --card-bg: var(--c-own);
  }
  .empty {
    border-style: dashed;
    color: var(--c-muted);
  }
  .info {
    flex: 1;
    min-width: 0;
  }
  .name,
  .line {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .name {
    --fit-base: var(--card-name);
    min-height: var(--card-name-height);
    line-height: 1.1;
  }
  .chip {
    height: var(--turn-size);
    padding-inline: var(--s2);
    display: inline-flex;
    align-items: center;
    border-radius: var(--r-chip);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-size: var(--fs-small);
    font-weight: var(--fw-ui);
    white-space: nowrap;
  }
  .note {
    background: var(--c-note-bg);
    color: var(--c-note-text);
  }
  .eliminated {
    opacity: var(--eliminated-opacity);
  }
  .name :global(.box) {
    flex: 0 1 auto;
  }
  .level,
  .reason {
    background: var(--c-chip);
    color: var(--c-muted);
    padding-inline: var(--s1);
    font-size: var(--fs-compact);
  }
  .level {
    height: auto;
  }
  /* 時計は札の右に寄せ、手番の印と並んで入らないときだけ文字を小さくする */
  .clock {
    --fit-base: var(--card-clock);
    flex: 1;
    min-width: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
    line-height: 1.15;
  }
  .low {
    color: var(--c-danger);
  }
  @media (max-width: 1023px) {
    .card {
      padding-inline: var(--s1) var(--s2);
      gap: var(--s2);
    }
  }
</style>
