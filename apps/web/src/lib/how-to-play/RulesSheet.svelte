<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import TutorialCard from "#lib/tutorial/TutorialCard.svelte";
  import Sheet from "@tetraboard/ui/Sheet";
  import LazyBody from "#lib/sheet/LazyBody.svelte";
  import type { LobbyGame } from "#lib/lobby/catalog.ts";
  import { howToPlay } from "./lazy.ts";
  import { rulesPath } from "./pages.ts";

  let {
    game,
    close,
    tutorial,
    load = howToPlay.load,
  }: {
    game: LobbyGame;
    close: () => void;
    tutorial?: () => void;
    load?: typeof howToPlay.load;
  } = $props();
  function teach(event: MouseEvent) {
    const start = tutorial;
    const dialog = (event.currentTarget as HTMLElement).closest("dialog");
    if (dialog && start) dialog.addEventListener("close", start, { once: true });
    close();
  }

  const label = $derived(`${game.name}のルールと遊び方`);
</script>

<Sheet {label} {close} focusTarget="h2">
  <div class="heading">
    <h2 tabindex="-1">{label}</h2>
    <Button size="small" onclick={close}>閉じる</Button>
  </div>
  {#if tutorial}
    <div class="tutorial"><TutorialCard tutorial={teach} /></div>
  {/if}
  <LazyBody {load} failure="ルールと遊び方を読み込めませんでした。">
    {#snippet children(Component)}
      <Component gameId={game.id} heading="h3" toc={false} />
    {/snippet}
  </LazyBody>
  <footer>
    <a href={rulesPath(game.id)} target="_blank" rel="noopener">ルールと遊び方を新しいタブで開く</a>
  </footer>
</Sheet>

<style>
  :global(dialog):has(> .heading) {
    height: 100%;
  }
  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    margin-block-end: var(--s4);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-heading);
  }
  h2:focus {
    outline: none;
  }
  .tutorial {
    margin-block-end: var(--s4);
  }
  footer {
    padding-top: var(--s4);
    text-align: center;
  }
</style>
