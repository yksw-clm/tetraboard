<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";

  let {
    close,
    confirm,
    practice = false,
  }: { close: () => void; confirm: () => void; practice?: boolean } = $props();
</script>

<Dialog dismissOnBackdrop={false} label="退室しますか？" {close}>
  <h2>退室しますか？</h2>
  <p>
    {practice
      ? "退室すると、この練習対局は続けられません。"
      : "対局中に退室すると、負けになります。"}
  </p>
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
