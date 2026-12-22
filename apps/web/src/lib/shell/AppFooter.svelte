<script lang="ts">
  import LegalLinks from "./LegalLinks.svelte";
</script>

<footer>
  <LegalLinks />
</footer>

<style>
  footer {
    border-top: var(--bw) solid var(--c-border);
    background: var(--c-surface);
    padding: var(--s5) var(--s4) var(--s6);
    text-align: center;
  }
</style>
