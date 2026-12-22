<script lang="ts">
  import Dialog from "@tetraboard/ui/Dialog";
  import Button from "@tetraboard/ui/Button";
  let { choose, close }: { choose: (promote: boolean) => void; close: () => void } = $props();
</script>

<Dialog dismissOnBackdrop={false} label="成りますか？" {close}>
  <h2>成りますか？</h2>
  <div>
    <Button onclick={() => choose(false)}>成らない</Button><Button
      variant="primary"
      onclick={() => choose(true)}
    >
      成る
    </Button>
  </div>
</Dialog>

<style>
  h2 {
    margin: 0 0 var(--s4);
    font-size: var(--fs-heading);
  }
  div {
    display: flex;
    justify-content: flex-end;
    gap: var(--s2);
  }
</style>
