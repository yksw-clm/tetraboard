<script lang="ts">
  import Dialog from "@tetraboard/ui/Dialog";
  import Button from "@tetraboard/ui/Button";
  import { onMount, type Snippet } from "svelte";
  let { close, children }: { close: () => void; children: Snippet } = $props();

  onMount(() => {
    const desktop = matchMedia("(min-width: 1024px)");
    const update = () => {
      if (desktop.matches) close();
    };
    desktop.addEventListener("change", update);
    return () => desktop.removeEventListener("change", update);
  });
</script>

<Dialog label="チャット" {close} placement="bottom" focusTarget="h2">
  <div class="sheet">
    <div class="heading">
      <h2 tabindex="-1">チャット</h2>
      <Button size="small" onclick={close}>閉じる</Button>
    </div>
    <div class="content">{@render children()}</div>
  </div>
</Dialog>

<style>
  .sheet {
    height: min(
      var(--chat-sheet-height),
      calc(100dvh - var(--app-header-mobile) - var(--s8) - var(--s3))
    );
    display: flex;
    flex-direction: column;
  }
  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    outline: none;
    font-size: var(--fs-heading);
  }
  .content {
    flex: 1;
    min-height: 0;
  }
</style>
