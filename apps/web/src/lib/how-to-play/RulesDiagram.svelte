<script lang="ts">
  import { recoverImages } from "#lib/images/recovery.ts";
  import Board from "@tetraboard/shogi-ui/Board";
  import { provideShogiLook, standardLook } from "@tetraboard/shogi-ui/look";
  import CellBoard from "@tetraboard/stone-ui/CellBoard";
  import GoBoard from "@tetraboard/stone-ui/GoBoard";
  import DirectionBadge from "@tetraboard/ui/DirectionBadge";
  import { sides } from "#lib/games/four-shogi/presentation.ts";
  import { lastMoveMark, type StoneGameId } from "#lib/games/shared/last-move-mark.ts";
  import type { Diagram } from "./diagrams.ts";
  import type { RulesGameId } from "./pages.ts";

  let { diagram, gameId }: { diagram: Diagram; gameId: RulesGameId } = $props();
  // 着せ替えは自分の対局の画面だけで変える。図と絵は、ページが渡した組にかかわらず標準で描く（ADR 0139 の決定 5）。
  provideShogiLook(() => standardLook);
  // 石の盤の最後の手の色は、ルームの画面と同じ値を渡す（ADR 0082）。
  const mark = $derived(gameId in lastMoveMark ? lastMoveMark[gameId as StoneGameId] : undefined);
  const directions = { south: "南", west: "西", north: "北", east: "東" };
  const crop = $derived(diagram.type === "shogi" && diagram.crop);
  const compass = $derived(diagram.type === "shogi" && diagram.compass);
</script>

<figure {@attach recoverImages()} class:mini={crop}>
  <div class="frame" class:compass data-rules-board>
    {#if compass && diagram.type === "shogi"}
      {#each sides as side, index (side)}
        <div class="seat {side}" data-rules-seat>
          <span class="badge"><DirectionBadge direction={directions[side]} /></span>
          {#if diagram.order}<span class="order" data-rules-order>{index + 1}</span>{/if}
        </div>
      {/each}
    {/if}
    <div class:crop>
      <div class:full={crop}>
        {#if diagram.type === "shogi"}
          <Board
            pieces={diagram.pieces}
            marks={diagram.marks}
            selected={diagram.selected}
            lastMove={diagram.lastMove}
            check={diagram.check}
          />
        {:else if diagram.type === "reversi"}
          <CellBoard
            --last-move-mark={mark}
            size={8}
            stones={diagram.stones}
            marks={diagram.marks}
            lastMove={diagram.lastMove}
          />
        {:else}
          <GoBoard
            --last-move-mark={mark}
            size={15}
            stones={diagram.stones}
            highlights={diagram.highlights}
            forbidden={diagram.forbidden}
            lastMove={diagram.lastMove}
          />
        {/if}
      </div>
    </div>
  </div>
  <figcaption>{diagram.caption}</figcaption>
</figure>

<style>
  figure {
    min-width: 0;
    margin: 0;
    display: grid;
    align-content: start;
    gap: var(--s2);
  }
  figcaption {
    font-size: var(--fs-note);
    line-height: 1.6;
  }
  .frame {
    width: min(100%, 320px);
    position: relative;
  }
  .mini .frame {
    width: min(100%, 160px);
  }
  .compass {
    padding: var(--s6);
  }
  .seat {
    display: flex;
    align-items: center;
    gap: var(--s1);
    position: absolute;
    line-height: 1;
  }
  .badge {
    width: var(--s5);
    height: var(--s5);
    --seat-badge-font: var(--fs-note);
  }
  .order {
    font-size: var(--fs-note);
    font-weight: var(--fw-strong);
    color: var(--c-accent-text);
  }
  .north,
  .south {
    left: 50%;
    translate: -50% 0;
  }
  .north {
    top: var(--s1);
  }
  .south {
    bottom: var(--s1);
  }
  .west,
  .east {
    top: 50%;
    translate: 0 -50%;
    flex-direction: column;
  }
  .west {
    left: var(--s1);
  }
  .east {
    right: var(--s1);
  }
  .crop {
    aspect-ratio: 1;
    overflow: hidden;
    border-radius: var(--r-board);
    position: relative;
  }
  .full {
    width: calc(100% * 9.44 / 5);
    position: absolute;
    inset: 50% auto auto 50%;
    translate: -50% -50%;
  }
</style>
