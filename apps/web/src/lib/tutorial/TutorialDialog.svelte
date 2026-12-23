<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";

  let { close, confirm }: { close: () => void; confirm: () => void } = $props();
</script>

<Dialog dismissOnBackdrop={false} label="動かし方を教わりますか？" {close}>
  <h2>動かし方を教わりますか？</h2>
  <p>いまの対局は終わり、教わったあとに新しい対局を始めます。</p>
  <div class="actions">
    <Button onclick={close}>やめる</Button>
    <Button variant="primary" onclick={confirm}>教わる</Button>
  </div>
</Dialog>

<style>
  h2 {
    margin: 0;
    font-size: var(--fs-heading);
  }
  p {
    margin-block: var(--s3) var(--s4);
  }
  .actions {
    display: flex;
    gap: var(--s2);
    justify-content: flex-end;
  }
</style>
