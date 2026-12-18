<script lang="ts">
  import Dialog from "./Dialog.svelte";
  import type { Snippet } from "svelte";
  let { label, children, close }: { label: string; children: Snippet; close: () => void } =
    $props();
</script>

<Dialog {label} {close} placement="bottom">{@render children()}</Dialog>
