<script lang="ts">
  import { onMount } from "svelte";
  let { text, base, minimum = 9 }: { text: string; base?: number; minimum?: number } = $props();
  let box: HTMLSpanElement;
  let label: HTMLSpanElement;
  function measure() {
    label.style.fontSize = base === undefined ? "" : `${base}px`;
    const size = Number.parseFloat(getComputedStyle(label).fontSize);
    const range = document.createRange();
    range.selectNodeContents(label);
    const need = range.getBoundingClientRect().width;
    const room = box.getBoundingClientRect().width;
    if (room > 0 && need > room)
      label.style.fontSize = `${Math.max(minimum, Math.floor(((size * room) / need) * 2) / 2)}px`;
  }
  $effect(() => {
    void text;
    void base;
    void minimum;
    measure();
  });
  onMount(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  });
</script>

<span bind:this={box} class="box">
  <span
    bind:this={label}
    class="label"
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
    font-size: var(--fit-base, var(--fs-body));
    font-weight: var(--fw-strong);
  }
</style>
