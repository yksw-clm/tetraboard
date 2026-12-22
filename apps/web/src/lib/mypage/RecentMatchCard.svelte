<script lang="ts">
  import { avatarUrl } from "#lib/profile/avatars.ts";
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import { endedDate, resultLabel, type RecentMatch } from "./records";

  let { match, now }: { match: RecentMatch; now: number } = $props();
  const game = $derived(lobbyGame(match.gameId));
</script>

<article>
  <div class="heading">
    <div class="game">
      <strong>
        <a class="replay" href={`/matches/${match.publicId}`}>{game?.name ?? match.gameId}</a>
      </strong>
      {#if game?.seats === 4}<small>{modeLabels[match.mode]}</small>{/if}
    </div>
    <span class="result" class:win={match.result === 1 || match.result === "win"}>
      {resultLabel(match.result)}
    </span>
  </div>
  <div class="details">
    <ul role="list" aria-label="相手">
      {#each match.opponents as opponent (opponent.seat)}
        <li>
          {#snippet player()}
            <Avatar kind={opponent.kind} image={opponent.avatar && avatarUrl(opponent.avatar)} />
            <FitText text={opponent.name} wrap />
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
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s2);
    padding: var(--s3) var(--s4);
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
  .heading,
  .details,
  .game {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1) var(--s2);
    align-items: baseline;
  }
  .heading,
  .details {
    justify-content: space-between;
  }
  small,
  time,
  ul {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .result {
    padding: calc(var(--s1) / 2) var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-note);
    font-weight: var(--fw-strong);
  }
  .win {
    background: var(--c-note-bg);
    color: var(--c-gold-text);
  }
  ul {
    flex: 0 1 auto;
    max-width: 100%;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1) var(--s2);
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
  li :global(.label) {
    font-weight: var(--fw-ui);
  }
  time {
    margin-inline-start: auto;
  }
</style>
