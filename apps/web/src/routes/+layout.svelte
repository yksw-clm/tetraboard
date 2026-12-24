<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 全画面で共有する CSS。
  import "@tetraboard/ui/tokens.css";
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { notifyLoginReturned } from "#lib/session-signal.ts";
  import { loadSettings } from "#lib/settings/settings.svelte.ts";
  import { audioUnlock } from "#lib/sound/unlock.ts";
  import { sendUsage } from "#lib/usage/send.ts";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
  $effect(() => {
    window["__tbClientErrors"]?.setRoute(page.route.id ?? "");
  });
  onMount(() => {
    // hydrate が済んだ。これより後は、読み込みに失敗しても開き直さない（ADR 0213）。
    window["__tbClientErrors"]?.ready?.();
    loadSettings();
    // ログインから戻ったときだけ、ほかのタブへ知らせる。このタブは読み直さない（ADR 0201）。
    notifyLoginReturned();
    // 画面を開いたことを 1 回だけ送る。画面の中の移動では送らない（ADR 0107）。
    sendUsage({ type: "visit", path: location.pathname });
    return audioUnlock.listen();
  });
</script>

{@render children()}
