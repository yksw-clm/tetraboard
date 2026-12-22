<script lang="ts">
  import { copyright, legalLinks } from "#lib/legal/links.ts";

  let { variant = "footer", select }: { variant?: "footer" | "drawer"; select?: () => void } =
    $props();
</script>

<div class:drawer={variant === "drawer"}>
  <nav aria-label="規約とお問い合わせ">
    {#each legalLinks as { href, label } (href)}
      <a {href} onclick={select}>{label}</a>
    {/each}
  </nav>
  <small>{copyright}</small>
</div>

<style>
  div {
    font-size: var(--fs-small);
    color: var(--c-muted);
    overflow-wrap: anywhere;
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--s1) var(--s4);
    margin-bottom: var(--s2);
  }
  a {
    display: flex;
    align-items: center;
    min-height: var(--control-sm);
    color: var(--c-text);
    text-decoration: none;
  }
  small {
    font-size: inherit;
  }
  .drawer nav {
    justify-content: flex-start;
  }
  .drawer a {
    color: inherit;
    text-decoration: underline;
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover {
      text-decoration: underline;
    }
  }
</style>
