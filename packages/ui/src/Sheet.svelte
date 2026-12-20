<script lang="ts">
  import Dialog from "./Dialog.svelte";
  import type { Snippet } from "svelte";
  let {
    label,
    children,
    close,
    focusTarget,
  }: { label: string; children: Snippet; close: () => void; focusTarget?: string } = $props();
</script>

<Dialog {label} {close} {focusTarget} placement="bottom">{@render children()}</Dialog>
