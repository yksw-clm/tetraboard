<script lang="ts">
  import Dialog from "./Dialog.svelte";
  import type { Snippet } from "svelte";
  let {
    label,
    children,
    close,
    focusTarget,
    modal,
  }: {
    label: string;
    children: Snippet;
    close: () => void;
    focusTarget?: string;
    modal?: boolean;
  } = $props();
</script>

<Dialog {label} {close} {focusTarget} {modal} placement="bottom">{@render children()}</Dialog>
