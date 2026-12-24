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
    eliminated = false,
  }: {
    slots?: readonly { kind: string; name: string; count: number }[];
    angle?: number;
    selected?: string;
    pick?: (kind: string) => void;
    /** 脱落した人の駒台。盤上の駒と同じく、持ち駒を薄くする。 */
    eliminated?: boolean;
  } = $props();
</script>

<div class="box shogi-stand" style={shogiLookStyle(look())}>
  <div
    class="stand"
    class:eliminated
    class:point-left={angle === 270}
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
    /*
     * 枚数の印は駒台の太さから決め、駒の 44% を上限にする（PC の大きな駒台で、印が
     * 駒に対して大きくなりすぎないように）。読める大きさ（14px、字は 9px）を下限にする。
     * 駒が小さく、下限の印が駒の 44% より大きいときは、そのぶん印を駒の外へずらして
     * 字にかからないようにする（駒 32px 以上ではずらさず、27px 以下で 4px）。
     * ずらすのは駒台の内側の余白（--s1）まで。駒の押せる大きさ（枠）は変えない。
     */
    --count-size: clamp(14px, min(32cqmin, var(--size) * 0.44), 20px);
    --count-font: clamp(9px, min(20cqmin, var(--size) * 0.27), 12px);
    --count-shift: clamp(0px, (var(--count-size) - var(--size) * 0.44) * 2, var(--s1));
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
  /*
   * 左を向いた駒（angle 270）は字が駒の右に寄るので、横の駒台では印を左の角に置き、
   * 左の外へずらす。縦の駒台では字が上下の真ん中に来るので、ほかの向きと同じ右下にする。
   */
  @container (aspect-ratio >= 1) {
    .point-left span {
      right: auto;
      left: calc(-1 * var(--count-shift));
    }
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
  /* 盤上の脱落した人の駒（Board の .eliminated）と同じ濃さにする */
  .eliminated button {
    opacity: 0.6;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  span {
    position: absolute;
    z-index: 1;
    right: calc(-1 * var(--count-shift));
    bottom: 0;
    min-width: var(--count-size);
    height: var(--count-size);
    display: grid;
    place-items: center;
    border-radius: var(--count-size);
    border: var(--bw-strong) solid var(--c-wood);
    background: var(--shogi-count-bg, var(--c-text));
    color: var(--shogi-count-text, var(--c-surface));
    font-size: var(--count-font);
    font-weight: var(--fw-strong);
    /* ずらした印が隣の駒にかかっても、押したのは隣の駒にする */
    pointer-events: none;
  }
</style>
