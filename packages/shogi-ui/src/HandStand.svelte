<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 将棋の表示で使う CSS。
  import "./shogi.css";
  import { shogiLookStyle, useShogiLook } from "./look";
  import Piece from "./Piece.svelte";
  const look = useShogiLook();
  let {
    slots,
    angle = 0,
    selected,
    pick,
  }: {
    slots?: readonly { kind: string; name: string; count: number }[];
    angle?: number;
    selected?: string;
    pick?: (kind: string) => void;
  } = $props();
</script>

<div class="box shogi-stand" style={shogiLookStyle(look())}>
  <div
    class="stand"
    style:--image={look().board ? `url("${look().board}")` : "none"}
    style:--slots={Math.max(slots?.length ?? 1, 1)}
  >
    {#each (slots ?? []).filter(({ count }) => count > 0) as { kind, name, count } (kind)}
      <button
        type="button"
        class:chosen={kind === selected}
        disabled={!pick}
        aria-label={`${name} ${count}枚`}
        onclick={() => pick?.(kind)}
      >
        <svg viewBox="0 0 1 1" aria-hidden="true"><Piece {kind} {angle} /></svg>
        <span>{count}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  /*
   * 駒台は、渡された箱の大きさだけから向きと駒の大きさを決める（ADR 0018）。
   * 縦長の箱では縦に、横長の箱では横に並べ、駒は箱の短い辺に合わせる。
   * 置く側は --hand-size で駒の大きさを抑えられる。種類が多くて長さに入りきらないときは、
   * 1 枠を「長さ ÷ 種類の数」に縮める（ADR 0020）。
   * 持っている種類だけを、渡された順に始まりの側へ詰めて並べる。間は、すべての種類を
   * 持つときに長さいっぱいになる幅にする。置く側は --hand-gap で間を指定できる。
   * 始まりの側は書字方向に従う（横の駒台は
   * direction: rtl なら右から）。縦の駒台はいつも上から。
   */
  .box {
    container-type: size;
    width: 100%;
    height: 100%;
  }
  .stand {
    --default-hand-size: calc(100cqmin - 6px);
    /* 長い辺から内側の余白（6px × 2）と枠（1px × 2）を引き、種類の数で割る */
    --slot-size: calc((100cqmax - 14px) / var(--slots));
    --size: min(var(--hand-size, var(--default-hand-size)), var(--slot-size));
    --default-piece-count: clamp(14px, 32cqmin, 20px);
    --default-piece-count-font: clamp(9px, 20cqmin, 12px);
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: var(
      --hand-gap,
      calc((100cqmax - 14px - var(--slots) * var(--size)) / max(var(--slots) - 1, 1))
    );
    padding: var(--s1) 6px;
    width: 100%;
    height: 100%;
    background: var(--image) center / cover var(--c-wood);
    border-radius: var(--r-stand);
    border: var(--bw) solid var(--c-wood-border);
    box-shadow: var(--shadow-stand);
  }
  button {
    flex: none;
    width: var(--size);
    height: var(--size);
    padding: 0;
    border: 0;
    position: relative;
    background: transparent;
    border-radius: var(--r-chip);
  }
  button:not(:disabled) {
    cursor: pointer;
  }
  @container (aspect-ratio < 1) {
    .stand {
      flex-direction: column;
      padding: 6px var(--s1);
    }
  }
  .chosen {
    background: var(--c-selected);
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  span {
    position: absolute;
    right: 0;
    bottom: 0;
    width: var(--piece-count, var(--default-piece-count));
    height: var(--piece-count, var(--default-piece-count));
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: var(--bw-strong) solid var(--c-wood);
    background: var(--shogi-count-bg, var(--c-text));
    color: var(--shogi-count-text, var(--c-surface));
    font-size: var(--piece-count-font, var(--default-piece-count-font));
    font-weight: var(--fw-strong);
  }
</style>
