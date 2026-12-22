<script lang="ts">
  let { muted = false }: { muted?: boolean } = $props();
</script>

<span class:muted>Premium</span>

<style>
  span {
    padding: var(--premium-badge-padding, 2px var(--s2));
    border-radius: var(--r-chip);
    background: var(--c-note-bg);
    color: var(--c-gold-text);
    font-size: var(--premium-badge-font-size, var(--fs-label));
    font-weight: var(--fw-strong);
  }
  .muted {
    background: var(--c-chip);
    color: var(--c-chip-text);
  }
</style>
