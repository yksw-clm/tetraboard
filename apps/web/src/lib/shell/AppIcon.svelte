<script lang="ts">
  let { icon }: { icon: "home" | "menu" | "close" } = $props();
  const paths = {
    home: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
    menu: "M4 7h16M4 12h16M4 17h16",
    close: "M6 6l12 12M18 6 6 18",
  };
</script>

<svg
  aria-hidden="true"
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
>
  <path d={paths[icon]} />
</svg>

<style>
  svg {
    flex: none;
    width: var(--app-icon-size, var(--s6));
    height: var(--app-icon-size, var(--s6));
  }
</style>
