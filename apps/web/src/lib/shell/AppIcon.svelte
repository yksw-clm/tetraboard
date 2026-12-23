<script lang="ts">
  let {
    icon,
  }: {
    icon: "home" | "menu" | "close" | "feedback" | "updates" | "board" | "bell" | "tournament";
  } = $props();
  const paths = {
    home: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
    menu: "M4 7h16M4 12h16M4 17h16",
    close: "M6 6l12 12M18 6 6 18",
    updates: "M4 10v4h3l6 4V6l-6 4zM16.5 9.5a3.5 3.5 0 0 1 0 5M19 7a7 7 0 0 1 0 10",
    board: "M3 4h13v10H9l-4 3v-3H3zM16 8h5v11h-3v3l-4-3h-3v-5",
    feedback: "M4 5h16v11h-9l-5 4v-4H4z",
    tournament:
      "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1.5A2.5 2.5 0 0 0 7.5 10M16 6h3v1.5A2.5 2.5 0 0 1 16.5 10M12 13v4M10 17h4M8.5 20h7",
    bell: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0",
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
