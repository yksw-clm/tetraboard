<script lang="ts">
  import { untrack } from "svelte";
  import Button from "@tetraboard/ui/Button";
  import AppearancePicker from "#lib/appearance/AppearancePicker.svelte";
  import { createCurrentAppearance } from "#lib/appearance/current.svelte.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  // 1 度だけ作り、data を読み直したときは選んだ組を残して合わせる。
  const appearance = createCurrentAppearance(untrack(() => data));
  $effect.pre(() => appearance.sync(data));
</script>

<PageMeta title="外観の設定 | TetraBoard" noindex />

<h2 id="appearance-heading">盤・駒・石の見た目</h2>
<div class="card" role="group" aria-labelledby="appearance-heading">
  {#if appearance.canSave}
    <AppearancePicker current={appearance} />
    <p>どの端末でも同じ見た目になります。対局中は、盤の上の「…」からも変えられます。</p>
  {:else}
    <p class="login-note">ログインするか、ゲストで遊び始めると選べます。</p>
    <Button href="/login?returnTo=%2Fsettings%2Fappearance">ログイン</Button>
  {/if}
</div>

<style>
  h2 {
    margin: 0 0 var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .card {
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  p {
    margin: var(--s3) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .login-note {
    margin: 0 0 var(--s3);
  }
</style>
