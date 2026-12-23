<script lang="ts">
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import KindMark from "./KindMark.svelte";
  import PersonName from "./PersonName.svelte";
  import ReplyCount from "./ReplyCount.svelte";
  import TournamentTime from "./TournamentTime.svelte";
  import { boardTime } from "./time";
  import { boardTopicTitle } from "./topic";
  import type { BoardTopic } from "./types";

  let { topic, now }: { topic: BoardTopic; now: number } = $props();
  const game = $derived(topic.gameId ? lobbyGame(topic.gameId)?.name : undefined);
  const time = $derived(topic.lastPostAt ?? topic.sortAt);
  const hasByline = $derived(!topic.deleted && (topic.tournament || topic.author || game));
</script>

<a class="row" class:own={topic.mine} href={`/board/${topic.number}`}>
  {#if !topic.deleted}
    <span class="mobile-marks"><KindMark kind={topic.kind} gameId={topic.gameId} /></span>
    <span class="desktop-mark"><KindMark kind={topic.kind} /></span>
  {/if}
  <time class="timestamp" datetime={new Date(time).toISOString()}>{boardTime(time, now)}</time>
  <span class="summary">
    <strong class:deleted={topic.deleted}>{boardTopicTitle(topic)}</strong>
    {#if hasByline}
      <span class="byline">
        {#if topic.tournament}
          <TournamentTime tournament={topic.tournament} {now} short />
        {:else if topic.author}
          <PersonName author={topic.author} size="row" />
        {/if}
        {#if game}<span class="desktop-game">
            {topic.tournament || topic.author ? "· " : ""}{game}
          </span>{/if}
        {#if topic.match}<span class="step">· {topic.match.step}手目</span>{/if}
      </span>
    {/if}
  </span>
  <span class="replies"><ReplyCount {topic} /></span>
</a>

<style>
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--s2);
    row-gap: var(--s1);
    min-height: var(--board-touch);
    padding: var(--s3) var(--s4);
    color: var(--c-text);
    text-decoration: none;
  }
  .row:hover {
    background: var(--c-surface-hover);
  }
  .row.own {
    background: var(--c-own);
  }
  .timestamp,
  .byline {
    color: var(--c-muted);
    font-size: var(--fs-small);
    --fit-base: var(--fs-small);
  }
  .mobile-marks {
    grid-area: 1 / 1;
  }
  .timestamp {
    grid-area: 1 / 2;
    justify-self: end;
  }
  .summary {
    display: contents;
  }
  strong {
    grid-area: 2 / 1 / 3 / -1;
    font-size: var(--fs-body);
    overflow-wrap: anywhere;
  }
  .deleted {
    color: var(--c-muted);
  }
  .byline {
    grid-area: 3 / 1;
    display: flex;
    align-items: center;
    min-width: 0;
    gap: var(--s1);
  }
  .step {
    white-space: nowrap;
  }
  .replies {
    grid-area: 3 / 2;
    justify-self: end;
  }
  .desktop-mark,
  .desktop-game {
    display: none;
  }
  @media (min-width: 1024px) {
    .row {
      grid-template-columns: calc(var(--s8) * 2) minmax(0, 1fr) calc(var(--s8) * 4) calc(
          var(--s8) * 4
        );
    }
    .mobile-marks {
      display: none;
    }
    .desktop-mark,
    .desktop-game {
      display: inline;
    }
    .summary {
      display: grid;
      gap: var(--s1);
      grid-area: 1 / 2;
    }
    .summary > * {
      grid-area: auto;
    }
    .replies {
      grid-area: 1 / 3;
    }
    .timestamp {
      grid-area: 1 / 4;
    }
  }
</style>
