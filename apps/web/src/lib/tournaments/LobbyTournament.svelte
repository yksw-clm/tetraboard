<script lang="ts">
  import GameArt from "#lib/lobby/GameArt.svelte";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import { createEntryClock } from "./entry-clock.svelte.ts";
  import { closingLabel, runningLabel, upcomingLabels, type EntryTournament } from "./entry.ts";

  let { events, now }: { events: readonly EntryTournament[]; now: number } = $props();
  const clock = createEntryClock(
    () => events,
    () => now,
  );
  const entry = $derived(clock.entry);
  const game = $derived(entry && lobbyGame(entry.event.gameId));
  const upcoming = $derived(
    entry?.phase === "upcoming" ? upcomingLabels(entry.event, clock.now) : null,
  );
  const lead = $derived(
    upcoming?.lead ??
      (entry?.phase === "running" ? runningLabel(entry.event) : entry && closingLabel(entry.event)),
  );
</script>

{#if entry}
  {@const { event, phase } = entry}
  <div class="entry">
    <a class:live={phase !== "upcoming"} href={`/tournaments/${event.number}`}>
      <span class="art">
        {#if game}<GameArt game={game.id} />{/if}
      </span>
      <span class="caption">
        <span class="lead" class:soon={upcoming?.soon || phase !== "upcoming"}>
          {#if phase === "running"}<span class="dot" aria-hidden="true"></span>{/if}
          {lead}
        </span>
        <strong>{event.title}</strong>
        {#if upcoming}<small>{upcoming.when}</small>{/if}
        {#if event.clock}<span class="chip">{event.clock}</span>{/if}
      </span>
      {#if phase === "upcoming"}
        <span class="chevron" aria-hidden="true">›</span>
      {:else}
        <span class="action">{phase === "running" ? "対局する" : "順位を見る"}</span>
      {/if}
    </a>
  </div>
{/if}

<style>
  .entry {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) 0;
  }
  a {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s3);
    padding: var(--s3) var(--s4);
    border: var(--bw-strong) solid transparent;
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    color: inherit;
    text-decoration: none;
  }
  .live {
    grid-template-columns: auto minmax(0, 1fr);
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
  }
  .art {
    width: var(--lobby-room-art);
    overflow: hidden;
    border-radius: var(--r-chip);
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  .live .art {
    width: calc(var(--lobby-room-art) * 1.5);
  }
  .caption {
    display: grid;
    min-width: 0;
  }
  .lead {
    display: flex;
    align-items: center;
    gap: var(--s1);
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-ui);
  }
  .soon {
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .dot {
    flex: none;
    width: var(--s2);
    height: var(--s2);
    border-radius: var(--r-pill);
    background: var(--c-accent);
  }
  strong {
    font-size: var(--fs-body);
  }
  .live strong {
    font-size: var(--fs-heading);
  }
  small {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .chip {
    justify-self: start;
    margin-block-start: var(--s1);
    padding-inline: var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-small);
    font-weight: var(--fw-ui);
  }
  .live .chip {
    background: var(--c-surface);
  }
  .chevron {
    color: var(--c-muted);
    font-size: var(--fs-lobby-title);
  }
  .action {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    justify-content: center;
    height: var(--control);
    border-radius: var(--r-button);
    background: var(--c-accent);
    color: var(--c-surface);
    font-size: var(--fs-body);
    font-weight: var(--fw-strong);
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover strong {
      text-decoration: underline;
    }
    a:hover .action {
      background: var(--c-accent-hover);
    }
  }
  @media (min-width: 1024px) {
    .live {
      grid-template-columns: auto minmax(0, 1fr) auto;
    }
    .action {
      grid-column: auto;
      min-width: var(--lobby-entry-action);
      padding-inline: var(--s6);
    }
  }
</style>
