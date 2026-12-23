<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import ResultBadge from "@tetraboard/ui/ResultBadge";
  import Trophy from "@tetraboard/ui/Trophy";
  import { endedDate, resultLabel, resultTone } from "#lib/mypage/records.ts";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import { matchKindLabels } from "./match-kind.ts";
  import type { GameMatch } from "./game-matches.ts";

  let { match, now }: { match: GameMatch; now: number } = $props();
</script>

<article>
  <div class="details">
    {#if match.kind !== "human"}
      <span class={match.kind}>
        {#if match.kind === "rated"}<Trophy />{/if}{matchKindLabels[match.kind]}
      </span>
    {/if}
    {#if match.moves !== null}<span>{match.moves}手</span>{/if}
  </div>
  <ul role="list">
    {#each match.players as player (player.seat)}
      <li>
        <ResultBadge
          text={resultLabel(player.result)}
          tone={resultTone(player.result)}
          size="small"
        />
        {#snippet name()}
          <Avatar
            ringSpace
            kind={player.kind}
            premium={player.premium}
            {...avatarImage(player.avatar)}
          />
          <FitText text={player.name} wrap />
          <PremiumNameSuffix premium={player.premium} />
        {/snippet}
        {#if player.accountId}
          <a
            class="player"
            class:viewer={player.viewer}
            href={`/users/${encodeURIComponent(player.accountId)}`}
          >
            {@render name()}
          </a>
        {:else}
          <span class="player" class:viewer={player.viewer}>{@render name()}</span>
        {/if}
      </li>
    {/each}
  </ul>
  <a class="replay" href={`/matches/${match.publicId}`}>
    <span class="visually-hidden">棋譜を開く </span>
    <time datetime={new Date(match.endedAt).toISOString()}>{endedDate(match.endedAt, now)}</time>
  </a>
</article>

<style>
  article {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "details time" "players players";
    gap: var(--s1) var(--s2);
    align-items: center;
    padding: var(--s2) var(--s3);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  a {
    text-decoration: none;
    color: inherit;
  }
  .details {
    grid-area: details;
    display: flex;
    align-items: center;
    gap: var(--s1);
    white-space: nowrap;
  }
  .details,
  time {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .rated,
  .tournament {
    display: inline-flex;
    align-items: center;
    gap: calc(var(--s1) / 2);
    border-radius: var(--r-chip);
    padding-inline: var(--s1);
    font-weight: var(--fw-strong);
  }
  .rated {
    background: var(--c-note-bg);
    color: var(--c-note-text);
    --trophy-size: var(--s3);
  }
  .tournament,
  .viewer {
    background: var(--c-accent-soft);
  }
  .tournament {
    color: var(--c-accent-text);
  }
  ul {
    grid-area: players;
    display: grid;
    gap: var(--bw);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--s1);
    min-width: 0;
  }
  .player {
    display: flex;
    align-items: center;
    gap: var(--s1);
    min-width: 0;
    padding-inline-end: var(--s1);
    border-radius: var(--r-chip);
    --avatar-size: var(--seat-badge-size);
    --fit-base: var(--fs-label);
  }
  a.player {
    position: relative;
    z-index: 1;
  }
  .replay {
    grid-area: time;
    white-space: nowrap;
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
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
    white-space: nowrap;
  }
</style>
