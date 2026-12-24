<script lang="ts">
  import Trophy from "@tetraboard/ui/Trophy";
</script>

<span class="winner-badge"><Trophy />前回優勝</span>

<style>
  .winner-badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--s1);
    padding-inline: var(--s1);
    border-radius: var(--r-chip);
    background: var(--c-note-bg);
    color: var(--c-gold-text);
    font-size: var(--fs-compact);
    font-weight: normal;
    white-space: nowrap;
    --trophy-size: var(--fs-compact);
  }
</style>
