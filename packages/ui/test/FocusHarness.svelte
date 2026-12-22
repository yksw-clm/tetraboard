<script lang="ts">
  import Dialog from "../src/Dialog.svelte";
  import Sheet from "../src/Sheet.svelte";

  let { sheet = false }: { sheet?: boolean } = $props();
  const Overlay = $derived(sheet ? Sheet : Dialog);
</script>

<!-- 緑の帯のように、入れ物が枠の色を白に上書きしている所で開く。 -->
<div style:--focus-color="var(--c-surface)" style:--dur-slow="0ms">
  <button type="button">帯のボタン</button>
  <Overlay label="編集" focusTarget="h2" close={() => {}}>
    <h2 tabindex="-1">編集</h2>
    <input aria-label="名前" />
    <button type="button">保存する</button>
  </Overlay>
</div>
