<script lang="ts">
  let { icon }: { icon: "home" | "menu" | "close" | "feedback" | "board" } = $props();
  const paths = {
    home: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
    menu: "M4 7h16M4 12h16M4 17h16",
    close: "M6 6l12 12M18 6 6 18",
    board: "M3 4h13v10H9l-4 3v-3H3zM16 8h5v11h-3v3l-4-3h-3v-5",
    feedback: "M4 5h16v11h-9l-5 4v-4H4z",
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
