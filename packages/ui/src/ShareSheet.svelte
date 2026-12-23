<script lang="ts">
  import type { Snippet, ComponentProps } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import Button from "./Button.svelte";
  import Dialog from "./Dialog.svelte";
  import Sheet from "./Sheet.svelte";
  import SheetActions from "./SheetActions.svelte";
  import ShareContent from "./ShareContent.svelte";

  let {
    label,
    close,
    controls,
    ...content
  }: ComponentProps<typeof ShareContent> & {
    label: string;
    close: () => void;
    controls?: Snippet;
  } = $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
</script>

<Overlay {label} {close} focusTarget={controls ? "input:checked" : ".share-copy"}>
  <section>
    <h2>{label}</h2>
    {@render controls?.()}
    {#key content.xPrimary}
      <ShareContent {...content} />
    {/key}
    <!-- 共有とコピーは途中で閉じても困らない。iOS では共有の画面を閉じても Promise が返らないことがあるので、閉じる道はいつも残す。 -->
    <SheetActions><Button size="large" onclick={close}>閉じる</Button></SheetActions>
  </section>
</Overlay>

<style>
  section {
    display: grid;
    gap: var(--s3);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-heading);
  }
</style>
