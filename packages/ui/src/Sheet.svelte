<script lang="ts">
  import Dialog from "./Dialog.svelte";
  import type { Snippet } from "svelte";
  let {
    label,
    children,
    close,
    focusTarget,
    modal,
    dismissOnBackdrop,
    busy = false,
  }: {
    label: string;
    children: Snippet;
    close: () => void;
    focusTarget?: string;
    modal?: boolean;
    dismissOnBackdrop?: boolean;
    busy?: boolean;
  } = $props();
</script>

<Dialog {label} {close} {focusTarget} {modal} {dismissOnBackdrop} {busy} placement="bottom">
  {@render children()}
</Dialog>
