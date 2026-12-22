<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Sheet from "@tetraboard/ui/Sheet";
  import type { LobbyGame } from "#lib/lobby/catalog.ts";
  import HowToPlay from "./HowToPlay.svelte";
  import { rulesPath } from "./pages.ts";

  let { game, close }: { game: LobbyGame; close: () => void } = $props();
  const label = $derived(`${game.name}のルールと遊び方`);
</script>

<Sheet {label} {close} focusTarget="h2">
  <div class="heading">
    <h2 tabindex="-1">{label}</h2>
    <Button size="small" onclick={close}>閉じる</Button>
  </div>
  <HowToPlay gameId={game.id} heading="h3" toc={false} />
  <footer>
    <a href={rulesPath(game.id)} target="_blank" rel="noopener">ルールと遊び方を新しいタブで開く</a>
  </footer>
</Sheet>

<style>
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
  footer {
    padding-top: var(--s4);
    text-align: center;
  }
</style>
