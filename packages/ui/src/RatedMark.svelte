<script lang="ts">
  import Trophy from "./Trophy.svelte";
</script>

<span><Trophy />レート戦</span>

<style>
  span {
    display: inline-flex;
    align-items: center;
    flex: none;
    gap: calc(var(--s1) / 2);
    padding-inline: var(--s1);
    border-radius: var(--r-chip);
    background: var(--c-note-bg);
    color: var(--c-note-text);
    font-size: var(--fs-small);
    font-weight: var(--fw-strong);
    white-space: nowrap;
    --trophy-size: var(--s3);
  }
</style>
