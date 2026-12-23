<script lang="ts">
  import { isAccountChanged, useShownAccount } from "#lib/shown-account.ts";
  import { invalidateAll } from "$app/navigation";
  import { PLAYING_DISCONNECT_MS } from "@tetraboard/realtime-api";
  import Button from "@tetraboard/ui/Button";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { deviceDetail, deviceLabel, expiredLoginMessage, type SessionDevice } from "./devices";

  const shownAccount = useShownAccount();
  let {
    devices,
    deviceTotal,
    now,
  }: { devices: SessionDevice[]; deviceTotal: number; now: number } = $props();

  type Target = { id: string; label: string } | "all";
  let confirming = $state<Target | null>(null);
  let busy = $state(false);
  let status = $state("");
  let error = $state("");
  const noOthers = "ほかの端末ではログインしていません。";
  const failure = "ログアウトできませんでした。もう一度お試しください。";
  const otherCount = $derived(deviceTotal - Number(devices.some(({ current }) => current)));

  async function logout(target: Target) {
    if (busy) return;
    busy = true;
    status = "";
    error = "";
    try {
      const path = target === "all" ? "" : `/${encodeURIComponent(target.id)}`;
      const headers = shownAccount.headers();
      const response = await fetch(`/api/session/others${path}`, {
        method: "DELETE",
        ...(Object.keys(headers).length ? { headers } : {}),
      });
      if (response.ok) {
        const { ended } = (await response.json()) as { ended: number };
        status =
          ended === 0
            ? noOthers
            : target === "all"
              ? `ほかの ${ended} つの端末からログアウトしました。`
              : `${target.label} からログアウトしました。`;
      } else if (await isAccountChanged(response)) {
        error = await shownAccount.changed();
      } else if (response.status === 404) {
        status = "その端末はもうログインしていません。";
      } else {
        error = response.status === 401 || response.status === 403 ? expiredLoginMessage : failure;
      }
      confirming = null;
      if (response.ok || response.status === 404) await invalidateAll();
    } catch {
      confirming = null;
      if (!status) error = failure;
    } finally {
      busy = false;
    }
  }
</script>

<h2 id="devices">ログインしている端末</h2>
<div class="card rows">
  {#each devices as device (device.id)}
    {@const label = deviceLabel(device.device)}
    <div class="row" class:current={device.current}>
      <div class="name">
        <span>{label}</span>
        <small>{deviceDetail(device, now)}</small>
      </div>
      {#if !device.current}
        <Button
          size="small"
          disabled={busy}
          onclick={() => (confirming = { id: device.id, label })}
        >
          ログアウト
        </Button>
      {/if}
    </div>
  {/each}
</div>
{#if deviceTotal > devices.length}
  <p class="hint">ほか {deviceTotal - devices.length} つの端末でもログインしています。</p>
{/if}
{#if otherCount > 0}
  <div class="all">
    <Button variant="danger" size="small" disabled={busy} onclick={() => (confirming = "all")}>
      ほかの端末をすべてログアウト
    </Button>
  </div>
{:else if !status}
  <p class="hint">{noOthers}</p>
{/if}
{#if status}
  <p class="status" role="status">{status}</p>
{/if}
{#if error}
  <p class="error" role="alert">{error}</p>
{/if}

{#if confirming}
  {@const target = confirming}
  {@const title =
    target === "all"
      ? "ほかの端末からログアウトしますか"
      : `${target.label} からログアウトしますか`}
  <Sheet label={title} focusTarget=".cancel" close={() => (confirming = null)} {busy}>
    <div class="confirmation">
      <h3>{title}</h3>
      <p>
        {target === "all"
          ? `ほかの ${otherCount} つの端末でログインが切れます。`
          : "その端末ではログインが切れます。"}このブラウザはログインしたままです。
      </p>
      <p>
        その端末で対局中なら、切断として扱われ、{PLAYING_DISCONNECT_MS / 1000} 秒で負けになります。
      </p>
      <SheetActions>
        <Button variant="danger" onclick={() => logout(target)} disabled={busy}>
          ログアウトする
        </Button>
        <Button class="cancel" onclick={() => (confirming = null)} disabled={busy}>やめる</Button>
      </SheetActions>
    </div>
  </Sheet>
{/if}

<style>
  h2 {
    margin: var(--s5) 0 var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .card {
    padding: var(--s1) var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  .rows {
    overflow: clip;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--s3);
    min-height: var(--control-lg);
    padding-block: var(--s1);
  }
  .row + .row {
    border-top: var(--bw) solid var(--c-border);
  }
  .current {
    margin-inline: calc(-1 * var(--s4));
    padding-inline: var(--s4);
    background: var(--c-own);
  }
  .current:first-child {
    margin-top: calc(-1 * var(--s1));
    padding-top: calc(2 * var(--s1));
  }
  .current:last-child {
    margin-bottom: calc(-1 * var(--s1));
    padding-bottom: calc(2 * var(--s1));
  }
  .name {
    display: grid;
    min-width: 0;
    font-size: var(--fs-body);
    overflow-wrap: anywhere;
  }
  small,
  .hint {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .all {
    display: flex;
    justify-content: flex-end;
    margin-top: var(--s3);
  }
  .hint,
  .status,
  .error {
    margin: var(--s3) 0 0;
  }
  .status {
    color: var(--c-accent-text);
    font-size: var(--fs-note);
  }
  .error {
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
  .confirmation {
    display: grid;
    gap: var(--s3);
  }
  .confirmation h3,
  .confirmation p {
    margin: 0;
  }
</style>
