<script lang="ts">
  let { premium }: { premium?: boolean } = $props();
</script>

{#if premium}<span>（Premium）</span>{/if}

<style>
  span {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
