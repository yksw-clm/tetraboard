<script lang="ts">
  import Board from "@tetraboard/shogi-ui/Board";
  import CellBoard from "@tetraboard/stone-ui/CellBoard";
  import GridBoard from "@tetraboard/stone-ui/GridBoard";
  import type { LobbyGame } from "./catalog";
  import type { BoardStone, StoneColor } from "@tetraboard/stone-ui/colors";
  let { game, crop = "lobby" }: { game: LobbyGame["id"]; crop?: "lobby" | "board" } = $props();

  const fourShogi = [
    { x: 4, y: 6, kind: "king", angle: 0 },
    { x: 3, y: 6, kind: "gold", angle: 0 },
    { x: 5, y: 5, kind: "pawn", angle: 0 },
    { x: 1, y: 4, kind: "king", angle: 90 },
    { x: 2, y: 3, kind: "pawn", angle: 90 },
    { x: 1, y: 5, kind: "silver", angle: 90 },
    { x: 4, y: 2, kind: "king", angle: 180 },
    { x: 5, y: 2, kind: "gold", angle: 180 },
    { x: 3, y: 3, kind: "pawn", angle: 180 },
    { x: 7, y: 4, kind: "king", angle: 270 },
    { x: 6, y: 4, kind: "pawn", angle: 270 },
    { x: 7, y: 3, kind: "rook", angle: 270 },
    { x: 6, y: 6, kind: "bishop", angle: 0 },
    { x: 2, y: 6, kind: "knight", angle: 0 },
  ];
  const back = ["lance", "knight", "silver", "gold", "king", "gold", "silver", "knight", "lance"];
  const shogi = [
    ...back.map((kind, x) => ({ x, y: 8, kind, angle: 0 })),
    ...back.map((kind, x) => ({ x, y: 0, kind, angle: 180 })),
    ...[0, 1, 2, 3, 5, 6, 7, 8].map((x) => ({ x, y: 6, kind: "pawn", angle: 0 })),
    { x: 4, y: 5, kind: "pawn", angle: 0 },
    ...[0, 1, 2, 3, 4, 5, 6, 8].map((x) => ({ x, y: 2, kind: "pawn", angle: 180 })),
    { x: 7, y: 3, kind: "pawn", angle: 180 },
    { x: 1, y: 7, kind: "bishop", angle: 0 },
    { x: 7, y: 7, kind: "rook", angle: 0 },
    { x: 7, y: 1, kind: "bishop", angle: 180 },
    { x: 1, y: 1, kind: "rook", angle: 180 },
  ];
  function stones(color: StoneColor, list: [number, number][]): BoardStone[] {
    return list.map(([x, y]) => ({ x, y, color }));
  }
  const fourReversi = [
    ...stones("red", [
      [2, 2],
      [3, 2],
      [2, 3],
      [3, 3],
      [2, 4],
    ]),
    ...stones("black", [
      [4, 1],
      [5, 1],
      [4, 2],
      [6, 3],
    ]),
    ...stones("white", [
      [5, 2],
      [4, 3],
      [4, 4],
      [5, 4],
    ]),
    ...stones("blue", [
      [5, 3],
      [3, 4],
      [6, 2],
    ]),
  ];
  const reversi = [
    ...stones("black", [
      [2, 2],
      [3, 3],
      [4, 3],
      [3, 4],
      [5, 4],
      [4, 5],
      [2, 4],
    ]),
    ...stones("white", [
      [3, 2],
      [4, 2],
      [4, 4],
      [3, 5],
      [5, 3],
      [2, 3],
    ]),
  ];
  const gomoku = [
    ...stones("black", [
      [7, 6],
      [6, 7],
      [7, 7],
      [6, 8],
      [7, 8],
      [8, 5],
    ]),
    ...stones("white", [
      [8, 6],
      [5, 8],
      [8, 8],
      [6, 6],
      [9, 4],
      [5, 7],
    ]),
  ];
  const fourGomoku = [
    ...stones("black", [
      [5, 5],
      [6, 6],
      [7, 7],
    ]),
    ...stones("white", [
      [7, 6],
      [8, 6],
      [8, 8],
    ]),
    ...stones("red", [
      [6, 7],
      [6, 8],
      [6, 9],
      [6, 10],
    ]),
    ...stones("blue", [
      [8, 5],
      [9, 4],
      [10, 3],
      [8, 7],
    ]),
  ];
  const crops = {
    "four-shogi": { zoom: 1.15, offset: "0%", tint: "var(--c-lobby-shogi)" },
    shogi: { zoom: 1.1, offset: "18%", tint: "var(--c-lobby-shogi)" },
    "four-reversi": { zoom: 1.4, offset: "-14%", tint: "var(--c-lobby-four-reversi)" },
    reversi: { zoom: 1.4, offset: "-16%", tint: "var(--c-lobby-reversi)" },
    gomoku: { zoom: 1.5, offset: "-18%", tint: "var(--c-lobby-gomoku)" },
    "four-gomoku": { zoom: 1.5, offset: "-18%", tint: "var(--c-lobby-four-gomoku)" },
  };
  const framing = $derived(crops[game]);
</script>

<div class="art" class:full-board={crop === "board"} aria-hidden="true" style:--tint={framing.tint}>
  <div class="frame">
    <div class="board-crop" style:--zoom={framing.zoom} style:--offset={framing.offset}>
      {#if game === "four-shogi" || game === "shogi"}
        <Board pieces={game === "four-shogi" ? fourShogi : shogi} />
      {:else if game === "four-reversi" || game === "reversi"}
        <CellBoard size={8} stones={game === "four-reversi" ? fourReversi : reversi} />
      {:else}
        <GridBoard size={15} stones={game === "gomoku" ? gomoku : fourGomoku} />
      {/if}
    </div>
  </div>
</div>

<style>
  .art {
    aspect-ratio: var(--lobby-art-ratio, 2 / 1);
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
    transform: translate(-50%, calc(-50% + var(--offset)));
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
