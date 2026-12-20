<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";

  let { close, confirm }: { close: () => void; confirm: () => void } = $props();
</script>

<Dialog label="退室しますか？" {close}>
  <h2>退室しますか？</h2>
  <p>対局中に退室すると、負けになります。</p>
  <div class="confirmation">
    <Button onclick={close}>戻る</Button>
    <Button variant="danger" onclick={confirm}>退室する</Button>
  </div>
</Dialog>

<style>
  h2 {
    margin: 0 0 var(--s2);
    font-size: var(--fs-heading);
  }
  p {
    margin: 0 0 var(--s4);
    color: var(--c-muted);
  }
  .confirmation {
    display: flex;
    gap: var(--s2);
    justify-content: flex-end;
  }
</style>
