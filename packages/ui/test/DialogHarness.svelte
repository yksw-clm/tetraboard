<script lang="ts">
  import Dialog from "../src/Dialog.svelte";

  // テストは動きを減らす設定で走るので（vitest.browser.ts）、開く時間をここで決める。
  let { duration = "280ms" }: { duration?: string } = $props();
  let open = $state(false);
</script>

<div style:--dur-slow={duration}>
  <button type="button" onclick={() => (open = !open)}>表示を切り替える</button>
  {#if open}
    <Dialog label="確認" close={() => (open = false)}>
      <button type="button" onclick={() => (open = false)}>閉じる</button>
    </Dialog>
  {/if}
</div>
