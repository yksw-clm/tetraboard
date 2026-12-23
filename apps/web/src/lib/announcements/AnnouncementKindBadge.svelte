<script lang="ts">
  import { announcementKinds, parseAnnouncementKind } from "./kinds";

  let { kind }: { kind: string } = $props();
  const parsed = $derived(parseAnnouncementKind(kind));
</script>

{#if parsed}<span class="badge {parsed}">{announcementKinds[parsed]}</span>{/if}

<style>
  .badge {
    display: inline-block;
    flex: none;
    padding: calc(var(--s1) / 2) var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-small);
    font-weight: var(--fw-strong);
    line-height: 1.3;
    white-space: nowrap;
  }
  .feature {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
  .tournament {
    background: var(--c-note-bg);
    color: var(--c-note-text);
  }
</style>
