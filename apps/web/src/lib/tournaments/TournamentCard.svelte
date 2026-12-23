<script lang="ts">
  import GameArt from "#lib/lobby/GameArt.svelte";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import type { CurrentTournament } from "#lib/server/tournaments/reads.ts";

  let {
    event,
    live = false,
    next = false,
  }: { event: CurrentTournament; live?: boolean; next?: boolean } = $props();
  const game = $derived(lobbyGame(event.gameId));
</script>

<a class:live href={`/tournaments/${event.number}`}>
  <span class="art">
    {#if game}<GameArt game={game.id} />{/if}
  </span>
  <span class="caption">
    {#if !live}<small>{next ? "次の大会" : game?.name}</small>{/if}
    <strong>{event.title}</strong>
    <small>
      {live
        ? event.status === "closing"
          ? "結果待ち"
          : `${event.end}まで`
        : `${event.date} ${event.start}〜`}
    </small>
    {#if event.status === "cancelled" || event.clock}
      <span class="chip">{event.status === "cancelled" ? "中止" : event.clock}</span>
    {/if}
  </span>
  <span class="chevron" aria-hidden="true">›</span>
</a>

<style>
  a {
    display: grid;
    align-items: center;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: var(--s3);
    padding: var(--s3) var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    color: inherit;
    text-decoration: none;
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
  .live strong {
    font-size: var(--fs-heading);
  }
  .caption {
    display: grid;
    min-width: 0;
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
