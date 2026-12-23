<script lang="ts">
  import { TOURNAMENT_NOTICE_MINUTES, weeklyTournamentNoticeLabel } from "@tetraboard/tournament";
  import Button from "@tetraboard/ui/Button";
  import { onMount } from "svelte";
  import Segmented from "@tetraboard/ui/Segmented";
  import InstallHelp from "./InstallHelp.svelte";
  import { loadSettings, settings } from "#lib/settings/settings.svelte.ts";
  import { enableRoomNotice } from "./enable-room-notice.ts";
  import { pushDevice } from "./device.svelte.ts";
  import { pushGameIds, pushGameLabels, type PushGameId } from "./games.ts";

  let { publicKey, canSave }: { publicKey?: string | null; canSave: boolean } = $props();
  const device = pushDevice(() => publicKey);
  const options = [
    { value: "on", label: "オン" },
    { value: "off", label: "オフ" },
  ];
  const unavailable = $derived(!!device.support && device.support !== "ok");
  let pending = $state<{ game: PushGameId; enabled: boolean }>();
  let roomSaving = $state(false);
  let roomFailed = $state(false);
  onMount(() => {
    loadSettings();
    return device.start();
  });

  async function chooseRoom(value: string | undefined) {
    if (value === undefined || settings.roomNotice === (value === "on")) return;
    roomFailed = false;
    if (value === "off") {
      settings.setRoomNotice(false);
      roomFailed = settings.saveFailed;
      return;
    }
    const requested = enableRoomNotice();
    roomSaving = true;
    try {
      const permission = await requested;
      roomFailed = permission === undefined || (permission === "granted" && settings.saveFailed);
      device.refreshSupport();
    } finally {
      roomSaving = false;
    }
  }

  async function choose(game: PushGameId, value: string | undefined) {
    if (value === undefined || device.games[game] === (value === "on")) return;
    const save = device.choose(game, value === "on");
    pending = { game, enabled: value === "on" };
    try {
      await save;
    } finally {
      pending = undefined;
    }
  }
</script>

<h2 id="browser-push-heading">ブラウザ通知（この端末）</h2>
<div class="card" role="group" aria-labelledby="browser-push-heading">
  {#if publicKey && !canSave}
    <p class="login">ログインするか、ゲストで遊び始めると大会の開始の通知を選べます。</p>
    <Button href="/login?returnTo=%2Fsettings%2Fnotifications">ログイン</Button>
  {/if}
  {#if device.support}
    <div class="status" class:unavailable>
      {#if device.support === "denied"}
        このブラウザで、TetraBoard
        の通知が止められています。ブラウザの設定（アドレス欄の左の印など）で通知を許可してください。
      {:else if device.support === "ios-tab"}
        <p>iPhone と iPad では、ホーム画面に追加して、そこから開いたときだけ通知を選べます。</p>
        <InstallHelp />
      {:else if device.support === "unsupported"}
        このブラウザは通知に対応していません。
      {:else if device.permission === "granted"}
        このブラウザは通知を受け取れます。
      {:else}
        オンにすると、ブラウザが通知を受け取ってよいかを聞きます。
      {/if}
    </div>
  {/if}
  <fieldset class:unavailable disabled={device.support !== "ok" || roomSaving || device.saving}>
    <legend>
      ルームに人が来た
      <small>自分が作ったルームの待機の画面を開いている間</small>
    </legend>
    <Segmented
      name="room-notice"
      {options}
      bind:value={() => (roomSaving || settings.roomNotice ? "on" : "off"), chooseRoom}
    />
  </fieldset>
  {#each publicKey ? pushGameIds : [] as game (game)}
    <fieldset
      class:unavailable
      disabled={!canSave || !device.ready || device.saving || roomSaving || unavailable}
    >
      <legend>
        {pushGameLabels[game].name}大会の開始
        <small>
          毎週{pushGameLabels[game].day}
          {weeklyTournamentNoticeLabel(game)}（開始の {TOURNAMENT_NOTICE_MINUTES} 分前）
        </small>
      </legend>
      <Segmented
        name={`push-${game}`}
        {options}
        bind:value={
          () => ((pending?.game === game ? pending.enabled : device.games[game]) ? "on" : "off"),
          (value) => choose(game, value)
        }
      />
    </fieldset>
  {/each}
  {#if device.failed || roomFailed}<p role="alert">通知の設定を保存できませんでした。</p>{/if}
</div>

<style>
  h2 {
    margin: var(--s5) 0 var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .card {
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  .status {
    margin-bottom: var(--s4);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-chip);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-size: var(--fs-label);
  }
  .status.unavailable {
    background: var(--c-note-bg);
    color: var(--c-note-text);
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
  fieldset.unavailable {
    opacity: 0.55;
  }
  legend {
    margin-bottom: var(--s2);
    padding: 0;
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  small {
    display: block;
    color: var(--c-muted);
    font-size: var(--fs-small);
    font-weight: normal;
  }
  p {
    margin: 0;
  }
</style>
