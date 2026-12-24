<script lang="ts">
  import Avatar from "./Avatar.svelte";
  import type { Snippet } from "svelte";
  import SeatBadge from "./SeatBadge.svelte";
  import PremiumNameSuffix from "./PremiumNameSuffix.svelte";
  import FitText from "./FitText.svelte";
  let {
    name,
    image,
    fallback,
    premium,
    calm,
    cpu,
    badge,
    note,
    noteSpoken,
    clock,
    low,
    turn,
    elimination,
    empty,
    host,
    champion,
    mine,
    connection,
    ready = false,
  }: {
    image?: string;
    fallback?: string;
    premium?: boolean;
    calm?: boolean;
    name?: string;
    cpu?: string | true;
    badge?: Snippet;
    note?: string;
    noteSpoken?: string;
    clock?: string;
    low?: boolean;
    turn?: boolean;
    elimination?: string;
    empty?: boolean;
    host?: boolean;
    champion?: boolean;
    mine?: boolean;
    ready?: boolean;
    connection?: "online" | "offline";
  } = $props();
  let wrapped = $state(false);
</script>

<div
  class="card"
  class:turn={turn && !elimination}
  class:eliminated={!!elimination}
  class:empty
  class:mine
>
  {#if name}
    <Avatar
      ringSpace
      {image}
      {fallback}
      {premium}
      {calm}
      {host}
      {champion}
      {connection}
      kind={cpu ? "cpu" : empty ? "empty" : "human"}
    >
      {#if badge}<SeatBadge>{@render badge()}</SeatBadge>{/if}
    </Avatar>
    <div class="info">
      <div class="name" class:wrapped>
        <FitText text={name} wrap maxLines={2} bind:wrapped />
        {#if cpu && !name.includes("CPU")}<span class="visually-hidden">（CPU）</span>{/if}
        <PremiumNameSuffix premium={premium && !cpu && !empty} />
        {#if typeof cpu === "string" && cpu}<span class="chip level">{cpu}</span>{/if}
      </div>
      {#if clock || turn || elimination || note}
        <div class="line">
          {#if elimination}<span class="chip reason">{elimination}</span>{:else if note}<span
              class="chip note"
            >
              {#if noteSpoken}
                <span aria-hidden="true">{note}</span>
                <span class="note-spoken">{noteSpoken}</span>
              {:else}
                {note}
              {/if}
            </span>{:else if turn}<span class="chip"> 手番 </span>{/if}
          {#if clock}<span class="clock" class:low><FitText text={clock} /></span>{/if}
        </div>
      {/if}
    </div>
  {/if}
  {#if ready}
    <span class="ready" role="img" aria-label="準備完了">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="m3.5 8 3 3 6-6"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  {/if}
</div>

<style>
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .card {
    --card-bg: var(--c-surface);
    --avatar-ring-w: 1.75px;
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding: var(--s1) var(--s3) var(--s1) 6px;
    height: 100%;
    background: var(--card-bg);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  .ready {
    position: absolute;
    top: -6px;
    right: -4px;
    width: 20px;
    height: 20px;
    display: grid;
    place-items: center;
    color: white;
    background: var(--c-accent);
    border: 2px solid var(--c-surface);
    border-radius: 50%;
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
  .note-spoken {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .eliminated {
    opacity: var(--eliminated-opacity);
  }
  .name :global(.box) {
    flex: 0 1 auto;
  }
  .name.wrapped {
    line-height: 1;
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
      gap: calc(var(--s2) - var(--s1) / 2);
      padding-inline: var(--s1) var(--s2);
    }
  }
</style>
