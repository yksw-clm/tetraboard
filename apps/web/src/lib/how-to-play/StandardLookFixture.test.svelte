<script lang="ts">
  import { provideShogiLook, standardLook } from "@tetraboard/shogi-ui/look";
  import GameArt from "#lib/lobby/GameArt.svelte";
  import HowToPlay from "./HowToPlay.svelte";

  let { part }: { part: "rules" | "art" } = $props();
  // ルームや練習のページが、本人の組を渡している状態を作る。
  provideShogiLook(() => ({
    ...standardLook,
    id: "other",
    pieces: "/other-pieces.webp",
    board: "/other-board.webp",
  }));
</script>

{#if part === "rules"}<HowToPlay gameId="four-shogi" />{:else}<GameArt game="shogi" />{/if}
