<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import Avatar from "@tetraboard/ui/Avatar";
  import Trophy from "@tetraboard/ui/Trophy";
  import ResultBadge from "@tetraboard/ui/ResultBadge";
  import { placementGames } from "@tetraboard/rating/public";
  import FitText from "@tetraboard/ui/FitText";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import GameIcon from "#lib/lobby/GameIcon.svelte";
  import { signedDelta } from "#lib/room/rated-result.ts";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import { endedDate, resultLabel, type RecentMatch } from "./records";

  let { match, now }: { match: RecentMatch; now: number } = $props();
  const game = $derived(lobbyGame(match.gameId));
  const tone = $derived(
    match.result === "win" || match.result === 1
      ? "first"
      : match.result === 2
        ? "second"
        : match.result === 3
          ? "third"
          : "rest",
  );
</script>

<article>
  <div class="thumbnail"><GameIcon game={game?.id} /></div>
  <div class="body">
    <div class="game">
      <strong>
        <a class="replay" href={`/matches/${match.publicId}`}>{game?.name ?? match.gameId}</a>
      </strong>
      {#if game?.seats === 4}<small>{modeLabels[match.mode]}</small>{/if}
    </div>
    <div class="outcome">
      <ResultBadge text={resultLabel(match.result)} {tone} />
      {#if match.rating}
        {#if "delta" in match.rating}
          <span class="delta" class:up={match.rating.delta > 0} class:down={match.rating.delta < 0}>
            <span class="visually-hidden">レート</span>
            {signedDelta(match.rating.delta)}
          </span>
        {:else}
          <span class="placement">認定中 {match.rating.placement}/{placementGames}</span>
        {/if}
      {/if}
      {#if match.rated}
        <span class="rated"><Trophy />レート戦</span>
      {/if}
    </div>
    <ul role="list" aria-label="相手">
      {#each match.opponents as opponent (opponent.seat)}
        <li>
          {#snippet player()}
            <Avatar
              kind={opponent.kind}
              premium={opponent.premium}
              {...avatarImage(opponent.avatar)}
            />
            <FitText text={opponent.name} wrap />
            <PremiumNameSuffix premium={opponent.premium} />
            {#if opponent.mate}<span class="mate">味方</span>{/if}
          {/snippet}
          {#if opponent.kind === "human" && opponent.accountId}
            <a class="opponent" href={`/users/${encodeURIComponent(opponent.accountId)}`}>
              {@render player()}
            </a>
          {:else}
            {@render player()}
          {/if}
        </li>
      {/each}
    </ul>
    <time datetime={new Date(match.endedAt).toISOString()}>{endedDate(match.endedAt, now)}</time>
  </div>
</article>

<style>
  a {
    color: inherit;
    text-decoration: none;
  }
  .replay::after {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    content: "";
  }
  article:has(.replay:focus-visible) {
    outline: var(--bw-strong) solid var(--c-accent);
  }
  .opponent {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--s1);
    min-width: 0;
  }
  article {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: var(--s3);
    padding: var(--s3);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
    transition:
      transform var(--dur-base) var(--ease-enter),
      box-shadow var(--dur-base) var(--ease-enter);
  }
  @media (hover: hover) and (pointer: fine) {
    article:hover {
      transform: translateY(var(--lift));
      box-shadow: var(--shadow-lift);
    }
  }
  article:active {
    transform: scale(var(--card-press-scale));
    box-shadow: var(--shadow-panel);
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      "game time"
      "outcome outcome"
      "opponents opponents";
    align-items: baseline;
    gap: calc(var(--s1) * 1.5) var(--s2);
  }
  .game,
  .outcome {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1) var(--s2);
  }
  .game {
    grid-area: game;
    align-items: baseline;
  }
  .outcome {
    grid-area: outcome;
    align-items: center;
  }
  small,
  time,
  ul,
  .placement {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .delta {
    color: var(--c-muted);
    font-weight: var(--fw-strong);
  }
  .up {
    color: var(--c-accent-text);
  }
  .down {
    color: var(--c-danger);
  }
  .rated,
  .mate {
    border-radius: var(--r-chip);
    font-weight: var(--fw-strong);
  }
  .rated {
    display: inline-flex;
    align-items: center;
    gap: calc(var(--s1) / 2);
    padding-inline: var(--s1);
    background: var(--c-note-bg);
    color: var(--c-note-text);
    font-size: var(--fs-small);
    --trophy-size: 12px;
  }
  .mate {
    flex: none;
    padding-inline: var(--s1);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-size: var(--fs-compact);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
    white-space: nowrap;
  }
  ul {
    grid-area: opponents;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1) var(--s3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--s1);
    min-width: 0;
    max-width: 100%;
    --avatar-size: var(--seat-badge-size);
    --fit-base: var(--fs-label);
  }
  li :global(.avatar) {
    margin: var(--avatar-ring-out);
  }
  li :global(.label) {
    font-weight: var(--fw-ui);
  }
  time {
    grid-area: time;
    white-space: nowrap;
  }
</style>
