<script lang="ts">
  import { onMount } from "svelte";
  import GameArt from "./GameArt.svelte";
  import type { LobbyGame } from "./catalog";

  let { game }: { game?: LobbyGame["id"] } = $props();
  let element: HTMLDivElement;
  let visible = $state(false);

  // 絵を描く前も、GameArt と同じ地の色で場所を確保する。
  const tints: Record<LobbyGame["id"], string> = {
    "four-shogi": "var(--c-lobby-shogi)",
    shogi: "var(--c-lobby-shogi)",
    "four-reversi": "var(--c-lobby-four-reversi)",
    reversi: "var(--c-lobby-reversi)",
    gomoku: "var(--c-lobby-gomoku)",
    "four-gomoku": "var(--c-lobby-four-gomoku)",
  };

  onMount(() => {
    if (typeof IntersectionObserver === "undefined") {
      visible = true;
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        visible = true;
        observer.disconnect();
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  });
</script>

<div
  class="icon"
  bind:this={element}
  aria-hidden="true"
  style:background={game ? tints[game] : "var(--c-chip)"}
>
  {#if game && visible}<GameArt {game} />{/if}
</div>

<style>
  .icon {
    width: var(--game-icon-size, 60px);
    aspect-ratio: 1;
    overflow: hidden;
    border-radius: var(--r-chip);
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0px;
  }
  .icon :global(.art) {
    height: 100%;
  }
  .icon :global(.frame) {
    border-radius: 0;
  }
</style>
