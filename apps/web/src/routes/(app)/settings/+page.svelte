<script lang="ts">
  import AppearancePicker from "#lib/appearance/AppearancePicker.svelte";
  import { createCurrentAppearance } from "#lib/appearance/current.svelte.ts";
  import PremiumManage from "#lib/premium/PremiumManage.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { onMount, untrack } from "svelte";
  import Segmented from "@tetraboard/ui/Segmented";
  import Button from "@tetraboard/ui/Button";
  import { settings, loadSettings } from "#lib/settings/settings.svelte.ts";
  import type { SoundLevel } from "#lib/settings/read.ts";
  import { soundPlayer } from "#lib/sound/player.ts";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();

  // 1 度だけ作り、data を読み直したときは選んだ組を残して合わせる。
  const appearance = createCurrentAppearance(untrack(() => data));
  $effect.pre(() => appearance.sync(data));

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

<PageMeta title="設定 | TetraBoard" noindex />

<main>
  <h1>設定</h1>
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
  <p class="storage">設定はこの端末のブラウザに保存します。</p>
  {#if appearance.canSave}
    <h2 class="appearance-heading" id="appearance-heading">盤・駒・石の見た目</h2>
    <div class="card" role="group" aria-labelledby="appearance-heading">
      <AppearancePicker current={appearance} />
      <p>どの端末でも同じ見た目になります。</p>
    </div>
  {/if}
  {#if data.premiumSummary}
    <h2 class="premium-heading">Premium</h2>
    <PremiumManage
      summary={data.premiumSummary}
      offered={data.offered}
      portalAvailable={data.portalAvailable}
      suspended={data.suspended}
      portalError={form?.portalError}
    />
  {/if}
  {#if data.account.state !== "none"}
    <h2 class="account-heading" id="account-heading">アカウント</h2>
    <div class="card account-card" role="group" aria-labelledby="account-heading">
      <span>退会</span>
      <Button variant="danger" size="small" href="/settings/account-deletion">
        退会の手続きへ
      </Button>
    </div>
  {/if}
</main>

<style>
  main {
    max-width: var(--app-settings-width);
    margin-inline: auto;
    padding: var(--s5) var(--s4) var(--s8);
  }
  h1 {
    margin: 0 0 var(--s4);
    font-size: var(--fs-lobby-title);
  }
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
  .appearance-heading,
  .premium-heading,
  .account-heading {
    margin-top: var(--s5);
  }
  .account-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s3);
    font-size: var(--fs-label);
  }
</style>
