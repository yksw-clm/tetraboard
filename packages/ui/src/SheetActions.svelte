<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<div data-sheet-actions>
  {@render children()}
</div>

<style>
  div {
    position: sticky;
    bottom: 0;
    display: grid;
    gap: var(--s3);
    background: var(--c-surface);
    border-top: var(--bw) solid var(--c-border);
    /*
     * 親の行間とダイアログの余白を背景に含め、ボタンの位置は変えない。左右は、ダイアログの端から
     * ボタンまでの余白（--sheet-actions-bleed）だけはみ出し、区切りの線をダイアログの端までつなぐ。
     * 中身の箱が自分でも左右の余白を持つときは、呼ぶ側がその分を足した値を決める。
     */
    margin: calc(-1 * var(--s2)) calc(-1 * var(--sheet-actions-bleed, var(--s4))) 0;
    padding: calc(var(--s2) - var(--bw)) var(--sheet-actions-bleed, var(--s4))
      var(--dialog-padding-bottom);
  }
</style>
