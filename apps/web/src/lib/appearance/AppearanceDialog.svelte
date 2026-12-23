<script lang="ts">
  import type { Component, ComponentProps } from "svelte";
  import type AppearanceSheet from "./AppearanceSheet.svelte";

  type Props = ComponentProps<typeof AppearanceSheet>;
  let props: Props = $props();
  // 選ぶ画面は開いたときに読む（初回 JS の上限のため）。{#await} は共通の実行時コードを増やすので使わない。
  let Sheet = $state<Component<Props>>();
  void import("./AppearanceSheet.svelte").then((module) => (Sheet = module.default));
</script>

{#if Sheet}
  <Sheet {...props} />
{/if}
