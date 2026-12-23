<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 掲示板の共通スタイル。
  import "#lib/board/board.css";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

{@render children()}
