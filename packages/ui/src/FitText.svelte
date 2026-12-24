<script lang="ts">
  import { onMount } from "svelte";
  import { observeResize } from "./observe-resize";
  let {
    text,
    base,
    minimum = 9,
    wrap = false,
    maxLines,
    wrapped = $bindable(false),
  }: {
    text: string;
    base?: number;
    minimum?: number;
    /** 下限でも入らないときだけ折り返す。 */
    wrap?: boolean;
    maxLines?: number;
    wrapped?: boolean;
  } = $props();
  let box: HTMLSpanElement;
  let label: HTMLSpanElement;
  function measure() {
    label.style.whiteSpace = "nowrap";
    label.style.fontSize = base === undefined ? "" : `${base}px`;
    const size = Number.parseFloat(getComputedStyle(label).fontSize);
    const range = document.createRange();
    range.selectNodeContents(label);
    const width = () => range.getBoundingClientRect().width;
    const need = width();
    const room = box.getBoundingClientRect().width;
    if (room <= 0 || need <= room) {
      wrapped = false;
      return;
    }
    let next = Math.max(minimum, Math.floor(((size * room) / need) * 2) / 2);
    label.style.fontSize = `${next}px`;
    // 字形の幅は文字の大きさに比例しきらない（フォントによる）。入るまで 0.5px ずつ下げる。
    while (next > minimum && width() > room) {
      next = Math.max(minimum, next - 0.5);
      label.style.fontSize = `${next}px`;
    }
    const overflow = wrap && width() > room;
    if (overflow) label.style.whiteSpace = "normal";
    wrapped = overflow;
  }
  $effect(() => {
    void text;
    void base;
    void minimum;
    void wrap;
    measure();
  });
  onMount(() => {
    // 箱を文字の幅に合わせる並び（flex: 0 1 auto）では、縮めたあと箱も縮んだままになり、外が広がっても
    // 箱の大きさは変わらない。入る幅を決める親も見て、広がったときに元の大きさへ戻す。
    const stops = [box, box.parentElement]
      .filter((element) => element !== null)
      .map((element) => observeResize(element, measure));
    return () => stops.forEach((stop) => stop());
  });
</script>

<span bind:this={box} class="box">
  <span
    bind:this={label}
    class="label"
    class:limited={wrapped && maxLines !== undefined}
    style:--fit-max-lines={maxLines}
    style:font-size={base === undefined ? undefined : base + "px"}
  >
    {text}
  </span>
</span>

<style>
  .box {
    min-width: 0;
    display: block;
    flex: 1;
  }
  .label {
    white-space: nowrap;
    overflow-wrap: anywhere;
    font-size: var(--fit-base, var(--fs-body));
    font-weight: var(--fit-weight, var(--fw-strong));
  }
  .label.limited {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--fit-max-lines);
    line-clamp: var(--fit-max-lines);
    overflow: hidden;
  }
</style>
