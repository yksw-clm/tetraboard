<script lang="ts">
  import AppIcon from "./AppIcon.svelte";
  import { navItems } from "./nav";
  let { pathname, select }: { pathname: string; select?: () => void } = $props();
</script>

<nav aria-label="メインナビゲーション">
  {#each navItems as item (item.href)}
    {@const selected =
      pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/"))}
    <a href={item.href} aria-current={selected ? "page" : undefined} onclick={select}>
      <AppIcon icon={item.icon} />{item.label}
    </a>
  {/each}
</nav>

<style>
  nav {
    display: grid;
    grid-auto-flow: var(--app-nav-flow, row);
    gap: var(--s1);
  }
  a {
    display: flex;
    align-items: center;
    gap: var(--app-nav-gap, var(--s2));
    height: var(--app-nav-height, var(--control));
    padding: 0 var(--s3);
    border-radius: var(--r-button);
    color: var(--c-text);
    text-decoration: none;
    font-weight: var(--fw-ui);
    white-space: nowrap;
    transition:
      background-color var(--dur-fast) var(--ease-enter),
      color var(--dur-fast) var(--ease-enter);
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover {
      background: var(--c-accent-soft);
      color: var(--c-accent-text);
    }
  }
  a[aria-current="page"] {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
</style>
