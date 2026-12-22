<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";

  let {
    ready,
    close,
    confirm,
  }: {
    ready: boolean;
    close: () => void;
    confirm: () => void;
  } = $props();
</script>

<Dialog dismissOnBackdrop={false} label="投了しますか？" {close}>
  <h2>投了しますか？</h2>
  <div class="confirmation">
    <Button onclick={close}>戻る</Button><Button
      variant="danger"
      disabled={!ready}
      onclick={confirm}
    >
      投了する
    </Button>
  </div>
</Dialog>

<style>
  h2 {
    margin: 0 0 var(--s4);
    font-size: var(--fs-heading);
  }
  .confirmation {
    display: flex;
    gap: var(--s2);
    justify-content: flex-end;
  }
</style>
