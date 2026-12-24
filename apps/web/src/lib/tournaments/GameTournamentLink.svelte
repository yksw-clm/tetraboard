<script lang="ts">
  import AppIcon from "#lib/shell/AppIcon.svelte";
  import FitText from "@tetraboard/ui/FitText";
  import WinnerBadge from "./WinnerBadge.svelte";
  import { dateLabel, timeLabel } from "./display.ts";
  import type { EntryPhase, EntryTournament } from "./entry.ts";

  let {
    gameId,
    weekly,
    champions = [],
    entry,
    now,
  }: {
    gameId: string;
    /** 「毎週土曜 20:00〜22:00」 */
    weekly: string;
    /** そのゲームの「前回優勝」の名前。同率なら全員（ADR 0215）。 */
    champions?: readonly string[];
    entry: { event: EntryTournament; phase: EntryPhase } | null;
    now: number;
  } = $props();

  const DAY_MS = 86_400_000;
  const JST_MS = 9 * 3_600_000;
  const today = (time: number) =>
    Math.floor((time + JST_MS) / DAY_MS) === Math.floor((now + JST_MS) / DAY_MS);
  const live = $derived(entry !== null && entry.phase !== "upcoming");
  const detail = $derived.by(() => {
    if (!entry) return [weekly];
    const { event, phase } = entry;
    if (phase === "running") {
      return [`${timeLabel(event.endsAt)} まで`, ...(event.clock ? [event.clock] : [])];
    }
    if (phase === "closing") return [`受付は ${timeLabel(event.lastStartAt)} まで`];
    const next = today(event.startsAt)
      ? `今日 ${timeLabel(event.startsAt)}から`
      : `次は ${dateLabel(event.startsAt, now)}`;
    return [weekly, next];
  });
</script>

<a class:live href={entry ? `/tournaments/${entry.event.number}` : `/tournaments?game=${gameId}`}>
  <span class="icon"><AppIcon icon="tournament" /></span>
  <span class="caption">
    <strong>
      大会
      {#if entry?.phase === "running"}<span class="tag">開催中</span>{/if}
      {#if entry?.phase === "closing"}<span class="tag">結果待ち</span>{/if}
    </strong>
    <small>
      {#each detail as part, i (part)}{#if i > 0}・{/if}<span class="part">{part}</span>{/each}
    </small>
    {#if champions.length}
      <span class="champions">
        <span class="badge"><WinnerBadge /></span>
        {#each champions as name, i (i)}<span class="champion">
            {#if i > 0}<span class="separator">・</span>{/if}<FitText text={name} wrap />
          </span>{/each}
      </span>
    {/if}
  </span>
  <span class="chevron" aria-hidden="true">›</span>
</a>

<style>
  a {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: var(--s3) var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    color: inherit;
    text-decoration: none;
  }
  .live {
    background: var(--c-accent-soft);
    box-shadow: inset 0 0 0 var(--bw-strong) var(--c-accent);
  }
  .icon {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--control);
    height: var(--control);
    border-radius: var(--r-pill);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    --app-icon-size: var(--seat-badge-size);
  }
  .live .icon {
    background: var(--c-surface);
  }
  .caption {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  strong {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .tag {
    padding-inline: var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-accent);
    color: var(--c-surface);
    font-size: var(--fs-small);
  }
  small {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .live small {
    color: var(--c-accent-text);
  }
  .champions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    row-gap: var(--s1);
    margin-block-start: var(--s1);
    font-size: var(--fs-note);
    font-weight: var(--fw-strong);
  }
  .badge {
    display: inline-flex;
    margin-inline-end: var(--s2);
  }
  .champion {
    display: inline-flex;
    min-width: 0;
    max-width: 100%;
  }
  .separator {
    color: var(--c-muted);
  }
  /* 日付の途中で折り返さず、「・」の所で分ける。 */
  .part {
    white-space: nowrap;
  }
  .chevron {
    color: var(--c-muted);
    font-size: var(--fs-lobby-title);
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover strong {
      text-decoration: underline;
    }
  }
</style>
