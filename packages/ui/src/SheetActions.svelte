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
     * 区切り線の上は親の行間（呼ぶ側はすべて --s3）に任せ、線の下はボタンまで --s3 空ける。
     * 左右は、ダイアログの端からボタンまでの余白（--sheet-actions-bleed）だけはみ出し、
     * 区切り線をダイアログの端までつなぐ。
     * 中身の箱が自分でも左右の余白を持つときは、呼ぶ側がその分を足した値を決める。
     */
    margin: 0 calc(-1 * var(--sheet-actions-bleed, var(--s4)));
    padding: var(--s3) var(--sheet-actions-bleed, var(--s4)) var(--dialog-padding-bottom);
  }
</style>
