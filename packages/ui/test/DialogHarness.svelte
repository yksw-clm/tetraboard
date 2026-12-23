<script lang="ts">
  import Dialog from "../src/Dialog.svelte";

  // テストは動きを減らす設定で走るので（vitest.browser.ts）、開く時間をここで決める。
  let {
    duration = "280ms",
    modal = true,
    placement = "center",
    dismissOnBackdrop = true,
    tall = false,
    busy = false,
    actions = false,
    href,
  }: {
    duration?: string;
    modal?: boolean;
    placement?: "center" | "bottom" | "left";
    dismissOnBackdrop?: boolean;
    tall?: boolean;
    busy?: boolean;
    /** 結果のシートのように、下に固定した操作の行を置く。 */
    actions?: boolean;
    href?: string;
  } = $props();
  let open = $state(false);
  let closes = $state(0);
</script>

<div style:--dur-slow={duration}>
  <button type="button" onclick={() => (open = !open)}>表示を切り替える</button>
  <output>{closes}</output>
  {#if open}
    <Dialog
      label="確認"
      {modal}
      {placement}
      {dismissOnBackdrop}
      {busy}
      close={() => {
        closes += 1;
        open = false;
      }}
    >
      <button type="button" onclick={() => (open = false)}>閉じる</button>
      <button type="button">別の操作</button>
      {#if href}<a {href}>移動</a>{/if}
      {#if tall}
        <div style:height="700px"></div>
        <label>入力 <input /></label>
      {/if}
      {#if actions}<div data-sheet-actions></div>{/if}
    </Dialog>
  {/if}
</div>
