<script lang="ts">
  import XLogo from "./XLogo.svelte";
</script>

<a
  href="https://x.com/tetraboard"
  target="_blank"
  rel="noopener noreferrer"
  aria-label="TetraBoard の公式 X（@tetraboard、新しいタブで開く）"
>
  <XLogo />
  <span>公式 X @tetraboard</span>
</a>

<style>
  a {
    display: inline-flex;
    align-items: center;
    gap: var(--s2);
    min-height: 44px;
    color: var(--c-muted);
    font-size: var(--fs-note);
    text-decoration: none;
    --provider-logo-size: var(--fs-note);
  }
  a :global(path) {
    fill: currentColor;
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover {
      text-decoration: underline;
    }
  }
</style>
