<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import GameArt from "#lib/lobby/GameArt.svelte";
  import { lobbyGames } from "#lib/lobby/catalog.ts";

  let { favoriteGames }: { favoriteGames: readonly string[] } = $props();
  const games = $derived(lobbyGames.filter(({ id }) => favoriteGames.includes(id)));
</script>

{#if games.length}
  <div class="favorites">
    <h3>好きなゲーム</h3>
    <ul role="list" aria-label="好きなゲーム">
      {#each games as game (game.id)}
        <li>
          <a href={`/games/${game.id}`}>
            <GameArt game={game.id} />
            <span class="name"><FitText text={game.name} wrap /></span>
          </a>
        </li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  .favorites {
    margin-bottom: var(--s5);
  }
  h3 {
    margin: 0 0 var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  ul {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--s2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  a {
    display: block;
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    overflow: hidden;
    color: var(--c-text);
    text-decoration: none;
    --lobby-art-ratio: 2;
  }
  .name {
    display: block;
    padding: var(--s2);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
    text-align: center;
    --fit-base: var(--fs-label);
  }
</style>
