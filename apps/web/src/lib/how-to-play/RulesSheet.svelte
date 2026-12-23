<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Sheet from "@tetraboard/ui/Sheet";
  import { onMount } from "svelte";
  import type { LobbyGame } from "#lib/lobby/catalog.ts";
  import { loadHowToPlay } from "./lazy.ts";
  import { rulesPath } from "./pages.ts";

  let {
    game,
    close,
    load = loadHowToPlay,
  }: { game: LobbyGame; close: () => void; load?: typeof loadHowToPlay } = $props();
  const label = $derived(`${game.name}のルールと遊び方`);
  let Component = $state.raw<Awaited<ReturnType<typeof loadHowToPlay>>>();
  let failed = $state(false);

  async function read() {
    failed = false;
    try {
      Component = await load();
    } catch {
      failed = true;
    }
  }

  onMount(() => void read());
</script>

<Sheet {label} {close} focusTarget="h2">
  <div class="heading">
    <h2 tabindex="-1">{label}</h2>
    <Button size="small" onclick={close}>閉じる</Button>
  </div>
  {#if Component}
    <Component gameId={game.id} heading="h3" toc={false} />
  {:else}
    <div class="placeholder" aria-busy={!failed}>
      {#if failed}
        <p role="alert">ルールと遊び方を読み込めませんでした。</p>
        <Button size="small" onclick={read}>もう一度読む</Button>
      {:else}
        <p>読み込み中</p>
      {/if}
    </div>
  {/if}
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
  .placeholder {
    min-block-size: calc(var(--s8) * 3);
  }
  .placeholder p {
    margin: 0 0 var(--s2);
  }
  footer {
    padding-top: var(--s4);
    text-align: center;
  }
</style>
