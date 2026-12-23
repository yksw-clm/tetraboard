<script lang="ts">
  import { page } from "$app/state";

  const tabs = [
    { href: "/settings/sound", label: "音" },
    { href: "/settings/appearance", label: "外観" },
    { href: "/settings/account", label: "アカウント" },
    { href: "/settings/notifications", label: "通知" },
  ];
  const selected = $derived(tabs.findIndex(({ href }) => href === page.url.pathname));
</script>

<nav class="tabbar" aria-label="設定の種類" style:--count={tabs.length} style:--selected={selected}>
  {#each tabs as { href, label }, index (href)}
    <a {href} aria-current={index === selected ? "page" : undefined} data-sveltekit-replacestate>
      {label}
    </a>
  {/each}
  <span class="indicator" aria-hidden="true"></span>
</nav>

<style>
  .tabbar {
    --inset: var(--s4);
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--count), minmax(0, 1fr));
    gap: var(--s1);
    margin: 0 calc(-1 * var(--inset)) var(--s4);
    padding-inline: var(--inset);
    border-bottom: var(--bw) solid var(--c-border);
  }
  .tabbar a {
    display: grid;
    place-items: center;
    height: var(--control);
    color: var(--c-muted);
    font-size: var(--fs-note);
    font-weight: var(--fw-ui);
    text-decoration: none;
  }
  .tabbar a[aria-current="page"] {
    color: var(--c-text);
    font-weight: var(--fw-strong);
  }
  .indicator {
    position: absolute;
    inset: auto auto calc(-1 * var(--bw)) var(--inset);
    width: calc((100% - 2 * var(--inset) - (var(--count) - 1) * var(--s1)) / var(--count));
    height: var(--bw-strong);
    background: var(--c-accent);
    transform: translateX(calc(var(--selected) * (100% + var(--s1))));
    transition: transform var(--dur-base) var(--ease-move);
    pointer-events: none;
  }
  @media (min-width: 700px) {
    .tabbar {
      --inset: 0px;
    }
  }
</style>
