<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import Button from "@tetraboard/ui/Button";
  import Segmented from "@tetraboard/ui/Segmented";
  import { notificationSettings, type NotificationSetting } from "#lib/notifications/types.ts";
  import PushSettings from "#lib/push/PushSettings.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const labels = {
    announcements: "運営のお知らせ",
    tournaments: "大会の結果",
    replies: "掲示板の返信",
  };
  const options = [
    { value: "on", label: "オン" },
    { value: "off", label: "オフ" },
  ];
  let selected = $derived({ ...data.settings });
  let saving = $state(false);
  let failed = $state(false);

  async function choose(setting: NotificationSetting, value: string | undefined) {
    if (saving || value === undefined) return;
    const enabled = value === "on";
    const previous = selected[setting];
    if (enabled === previous) return;
    selected = { ...selected, [setting]: enabled };
    saving = true;
    failed = false;
    try {
      const response = await fetch("/api/account/notification-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ setting, enabled }),
      });
      if (!response.ok) throw new Error("Notification setting");
      await invalidateAll();
    } catch {
      selected = { ...selected, [setting]: previous };
      failed = true;
    } finally {
      saving = false;
    }
  }
</script>

<PageMeta title="通知の設定 | TetraBoard" noindex />

<h2 id="notification-settings-heading">通知の種類</h2>
<div class="card" role="group" aria-labelledby="notification-settings-heading">
  {#if data.canSave}
    {#each notificationSettings as setting (setting)}
      {#if setting !== "replies" || data.member}
        <fieldset disabled={saving}>
          <legend>{labels[setting]}</legend>
          <Segmented
            name={setting}
            {options}
            bind:value={() => (selected[setting] ? "on" : "off"), (value) => choose(setting, value)}
          />
        </fieldset>
      {/if}
    {/each}
    {#if failed}<p role="alert">通知の設定を保存できませんでした。</p>{/if}
  {:else}
    <p>ログインするか、ゲストで遊び始めると選べます。</p>
    <Button href="/login?returnTo=%2Fsettings%2Fnotifications">ログイン</Button>
  {/if}
</div>

{#if data.vapidPublicKey}
  {#key data.vapidPublicKey}
    <PushSettings publicKey={data.vapidPublicKey} canSave={data.canSave} />
  {/key}
{/if}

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
  fieldset {
    min-width: 0;
    margin: 0;
    border: 0;
    padding: 0;
  }
  fieldset + fieldset {
    margin-top: var(--s4);
  }
  legend {
    margin-bottom: var(--s2);
    padding: 0;
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  p {
    margin: 0 0 var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
</style>
