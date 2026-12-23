<script lang="ts">
  import { notifySessionEnded } from "#lib/session-signal.ts";
  import { PLAYING_DISCONNECT_MS } from "@tetraboard/realtime-api";
  import Button from "@tetraboard/ui/Button";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { invalidateAll } from "$app/navigation";
  import type { ComponentProps } from "svelte";

  let {
    close,
    busy = $bindable(false),
    variant = "menu",
    size = "default",
  }: {
    close: () => void;
    busy?: boolean;
    variant?: ComponentProps<typeof Button>["variant"];
    size?: ComponentProps<typeof Button>["size"];
  } = $props();
  let failed = $state(false);
  let confirming = $state(false);
  const disconnectSeconds = PLAYING_DISCONNECT_MS / 1000;
  const endpoint = "/api/session/logout";

  async function checkedLogout(): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      return await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ check: true }),
        signal: controller.signal,
      });
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      clearTimeout(timer);
    }
    return fetch(endpoint, { method: "POST" });
  }

  async function logout(button: HTMLButtonElement, check: boolean) {
    if (busy) return;
    busy = true;
    failed = false;
    try {
      const response = check ? await checkedLogout() : await fetch(endpoint, { method: "POST" });
      if (check && response.status === 409) {
        const body = (await response.json()) as { error?: { code?: string } };
        if (body.error?.code === "playing") {
          button.focus({ preventScroll: true });
          confirming = true;
          return;
        }
      }
      if (!response.ok) throw new Error("logout");
      notifySessionEnded();
      if (confirming) {
        button.closest("dialog")?.close();
        confirming = false;
      }
      await invalidateAll();
      close();
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<div class:standalone={variant !== "menu"}>
  <Button
    {variant}
    {size}
    onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
      logout(event.currentTarget, true)}
    aria-disabled={busy}
  >
    ログアウト
  </Button>
  {#if failed && !confirming}<p class="failure" role="alert">ログアウトできませんでした。</p>{/if}
</div>

{#if confirming}
  <Sheet label="ログアウトの確認" focusTarget=".cancel" close={() => (confirming = false)} {busy}>
    <div class="confirmation">
      <p>
        対局中のルームがあります。ログアウトすると切断として扱われ、{disconnectSeconds} 秒で負けになります
      </p>
      {#if failed}<p class="failure" role="alert">ログアウトできませんでした。</p>{/if}
      <SheetActions>
        <Button
          variant="danger"
          onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
            logout(event.currentTarget, false)}
          disabled={busy}
        >
          ログアウトする
        </Button>
        <Button class="cancel" onclick={() => (confirming = false)} disabled={busy}>やめる</Button>
      </SheetActions>
    </div>
  </Sheet>
{/if}

<style>
  .standalone {
    display: contents;
  }
  .standalone .failure {
    grid-column: 1 / -1;
  }
  .confirmation {
    display: grid;
    gap: var(--s3);
  }
  .confirmation p {
    margin: 0;
  }
  .failure {
    color: var(--c-danger);
    font-size: var(--fs-note);
    margin: var(--s1) 0;
  }
</style>
