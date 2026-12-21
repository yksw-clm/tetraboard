<script lang="ts">
  import Dialog from "../src/Dialog.svelte";

  let { duration }: { duration?: string } = $props();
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
