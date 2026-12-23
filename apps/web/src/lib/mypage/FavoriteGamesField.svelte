<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import GameIcon from "#lib/lobby/GameIcon.svelte";
  import { lobbyGames } from "#lib/lobby/catalog.ts";
  import { FAVORITE_GAMES_MAX, parseFavoriteGames } from "#lib/profile/details.ts";

  let { value = $bindable() }: { value: string[] } = $props();
  const uid = $props.id();
  const full = $derived(value.length >= FAVORITE_GAMES_MAX);

  function holdInputFocus(event: PointerEvent) {
    // 入力欄の説明が閉じて札が動く前に、押し終える。
    if (document.activeElement?.matches('input[type="text"]')) event.preventDefault();
  }

  function toggle(id: string) {
    const next = value.includes(id) ? value.filter((game) => game !== id) : [...value, id];
    value = parseFavoriteGames(next) ?? value;
  }
</script>

<section class="field" aria-labelledby="{uid}-title" aria-describedby="{uid}-help">
  <div class="top">
    <h3 id="{uid}-title">好きなゲーム</h3>
    <span class:full>{value.length}/{FAVORITE_GAMES_MAX}</span>
  </div>
  <div class="games">
    {#each lobbyGames as game (game.id)}
      {@const selected = value.includes(game.id)}
      <button
        type="button"
        aria-pressed={selected}
        disabled={full && !selected}
        onpointerdown={holdInputFocus}
        onclick={(event) => {
          toggle(game.id);
          event.currentTarget.focus({ preventScroll: true });
        }}
      >
        <GameIcon game={game.id} />
        <span class="name"><FitText text={game.name} wrap /></span>
        {#if selected}<span class="mark" aria-hidden="true">✓</span>{/if}
      </button>
    {/each}
  </div>
  <p id="{uid}-help">
    {full
      ? "3 つまで選べます。替えるときは、選んだゲームを押して外します"
      : "プレイヤーページに出ます。ロビーの★とは別です"}
  </p>
</section>

<style>
  .field {
    display: grid;
    gap: var(--s2);
    padding: var(--s2) var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
  }
  .top {
    display: flex;
    justify-content: space-between;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  h3 {
    margin: 0;
    font-size: inherit;
  }
  .full {
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .games {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--s2);
  }
  button {
    position: relative;
    display: grid;
    justify-items: center;
    gap: var(--s1);
    padding: var(--s2) var(--s1);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
    cursor: pointer;
    --game-icon-size: 40px;
  }
  button[aria-pressed="true"] {
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
  }
  button:disabled {
    opacity: var(--disabled-opacity);
    cursor: default;
  }
  .name {
    width: 100%;
    --fit-base: var(--fs-label);
  }
  .mark {
    position: absolute;
    inset-block-start: var(--s1);
    inset-inline-end: var(--s1);
    display: grid;
    place-items: center;
    width: var(--s4);
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--c-accent);
    color: var(--c-surface);
    font-size: var(--fs-small);
    line-height: 1;
  }
  p {
    margin: 0;
    font-size: var(--fs-label);
    color: var(--c-muted);
  }
</style>
