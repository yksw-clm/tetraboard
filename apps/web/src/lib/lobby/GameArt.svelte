<script lang="ts">
  import Board from "@tetraboard/shogi-ui/Board";
  import { provideShogiLook, standardLook } from "@tetraboard/shogi-ui/look";
  import CellBoard from "@tetraboard/stone-ui/CellBoard";
  import GridBoard from "@tetraboard/stone-ui/GridBoard";
  import type { LobbyGame } from "./catalog";
  import { gameArtFocus, gameArtPositions as positions } from "./game-art-positions";
  let { game, crop = "lobby" }: { game: LobbyGame["id"]; crop?: "lobby" | "board" } = $props();
  // 着せ替えは自分の対局の画面だけで変える。図と絵は、ページが渡した組にかかわらず標準で描く（ADR 0139 の決定 5）。
  provideShogiLook(() => standardLook);

  /**
   * 札の切り抜きは、駒や石の重心（gameArtFocus）を中心にする。中心は盤の内側に収まる範囲で
   * 止める（CSS の clamp）。止める幅は札の比率（--lobby-art-ratio）と拡大率で決まる。
   * 将棋は両陣の重心が盤の真ん中になり、2:1 の札だと駒のない段ばかり映るので、先手の陣に寄せる。
   */
  const crops: Record<
    LobbyGame["id"],
    { zoom: number; tint: string; focus?: { x: number; y: number } }
  > = {
    "four-shogi": { zoom: 1.15, tint: "var(--c-lobby-shogi)" },
    shogi: { zoom: 1.1, tint: "var(--c-lobby-shogi)", focus: { x: 0.5, y: 0.75 } },
    "four-reversi": { zoom: 1.4, tint: "var(--c-lobby-four-reversi)" },
    reversi: { zoom: 1.4, tint: "var(--c-lobby-reversi)" },
    gomoku: { zoom: 1.5, tint: "var(--c-lobby-gomoku)" },
    "four-gomoku": { zoom: 1.5, tint: "var(--c-lobby-four-gomoku)" },
  };
  const framing = $derived(crops[game]);
  const focus = $derived(framing.focus ?? gameArtFocus[game]);
</script>

<div class="art" class:full-board={crop === "board"} aria-hidden="true" style:--tint={framing.tint}>
  <div class="frame">
    <div
      class="board-crop"
      style:--zoom={framing.zoom}
      style:--focus-x={focus.x}
      style:--focus-y={focus.y}
    >
      {#if game === "four-shogi" || game === "shogi"}
        <Board pieces={positions[game === "four-shogi" ? "four-shogi" : "shogi"]} />
      {:else if game === "four-reversi" || game === "reversi"}
        <CellBoard
          size={8}
          stones={positions[game === "four-reversi" ? "four-reversi" : "reversi"]}
        />
      {:else}
        <GridBoard size={15} stones={positions[game === "gomoku" ? "gomoku" : "four-gomoku"]} />
      {/if}
    </div>
  </div>
</div>

<style>
  .art {
    aspect-ratio: var(--lobby-art-ratio, 2);
    padding-inline: var(--lobby-art-inset, var(--s1));
    background: var(--tint);
    overflow: hidden;
  }
  .frame {
    position: relative;
    height: 100%;
    overflow: hidden;
    border-radius: var(--r-chip) var(--r-chip) 0 0;
  }
  .board-crop {
    position: absolute;
    left: 50%;
    top: 50%;
    width: calc(100% * var(--zoom));
    --limit-x: calc(0.5 - 1 / (2 * var(--zoom)));
    --limit-y: calc(0.5 - 1 / (2 * var(--zoom) * var(--lobby-art-ratio, 2)));
    transform: translate(
      calc(-50% + clamp(-1 * var(--limit-x), 0.5 - var(--focus-x), var(--limit-x)) * 100%),
      calc(-50% + clamp(-1 * var(--limit-y), 0.5 - var(--focus-y), var(--limit-y)) * 100%)
    );
  }
  .full-board {
    aspect-ratio: 1;
    padding: var(--board-art-inset, 0px);
  }
  .full-board .frame {
    border-radius: 0;
  }
  .full-board .board-crop {
    position: static;
    width: 100%;
    transform: none;
  }
</style>
