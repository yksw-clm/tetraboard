<script lang="ts">
  import { onMount } from "svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import Segmented from "@tetraboard/ui/Segmented";
  import { settings, loadSettings } from "#lib/settings/settings.svelte.ts";
  import type { SoundLevel } from "#lib/settings/read.ts";
  import { soundPlayer } from "#lib/sound/player.ts";

  const options: readonly { value: SoundLevel; label: string }[] = [
    { value: "off", label: "オフ" },
    { value: "low", label: "小" },
    { value: "medium", label: "中" },
    { value: "high", label: "大" },
  ];
  onMount(() => {
    loadSettings();
    soundPlayer.prepare();
    soundPlayer.prepareRest();
    return soundPlayer.cancelPreview;
  });

  function choose(value: SoundLevel | undefined) {
    if (value === undefined) return;
    settings.setSound(value);
    soundPlayer.preview(value);
  }
</script>

<PageMeta title="音の設定 | TetraBoard" noindex />

<h2 id="sound-heading">効果音</h2>
<div class="card" role="group" aria-labelledby="sound-heading">
  <Segmented name="sound" {options} bind:value={() => settings.sound, choose} />
  <p>
    選ぶと、その大きさで駒の音が鳴ります。駒や石を置いたとき、人が来たとき、対局の始まりと終わり、自分の番の残り
    5 秒で鳴ります。
  </p>
</div>
{#if settings.saveFailed}
  <p role="status">この画面では反映されていますが、次に開いたときには元に戻ることがあります。</p>
{/if}
<p>音が出ないときは、端末の音量と消音の設定を確かめてください。</p>
<p class="storage">音の設定はこの端末のブラウザに保存します。</p>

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
  .storage {
    margin-top: var(--s5);
  }
</style>
