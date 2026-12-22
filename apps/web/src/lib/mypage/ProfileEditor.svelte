<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { onMount } from "svelte";
  import Avatar from "@tetraboard/ui/Avatar";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import type { Account } from "#lib/auth.ts";
  import { autoAvatar, avatarPresets, avatarImage } from "#lib/profile/avatars.ts";
  import { handleLimit, type HandleChange } from "#lib/profile/handle-quota.ts";
  import { nameLength, parseHandle } from "#lib/profile/rules.ts";
  import HandleField from "./HandleField.svelte";
  import { handleLimitMessage } from "./handle-limit-message";

  let {
    account,
    close,
    handleChange = { windowUsed: 0, totalUsed: 0, nextAt: null, pastHandles: [] },
    now = Date.now(),
  }: {
    account: Exclude<Account, { state: "none" }>;
    close: () => void;
    handleChange?: HandleChange;
    now?: number;
  } = $props();
  let name = $state("");
  let handle = $state("");
  let avatar = $state<(typeof avatarPresets)[number]["id"]>(avatarPresets[0].id);
  let desktop = $state<boolean>();
  let saving = $state(false);
  let error = $state("");
  const currentHandle = $derived(account.profile.handle);
  const limit = $derived(handleLimit(handleChange));
  const parsedHandle = $derived(parseHandle(handle));
  const newHandle = $derived(
    !limit &&
      "handle" in parsedHandle &&
      parsedHandle.handle !== currentHandle &&
      !handleChange.pastHandles.includes(parsedHandle.handle ?? "")
      ? parsedHandle.handle
      : null,
  );
  const label = "プロフィールの編集";
  const messages: Record<string, string> = {
    invalid_name: "名前は URL や改行を含まない 1〜10 文字で入力してください。",
    reserved_name: "未設定の名前と同じ形の名前や「退会したプレイヤー」は使えません。",
    invalid_avatar: "アイコンを選んでください。",
    invalid_handle: "ID は半角の英小文字・数字・_ で 3〜20 文字で入力してください。",
    reserved_handle: "この ID は使えません。",
    handle_taken: "この ID はすでに使われています。",
    handle_requires_login: "ID を設定するにはログインしてください。",
    profile_limit: "短い間に保存が続きました。1 分ほど待ってからお試しください。",
  };

  function errorMessage(detail?: { code?: string; limit?: string; nextAt?: number }): string {
    if (detail?.code === "handle_change_limited") {
      if (detail.limit === "total") return handleLimitMessage({ limit: "total" }, now);
      if (detail.limit === "window" && typeof detail.nextAt === "number") {
        return handleLimitMessage({ limit: "window", nextAt: detail.nextAt }, Date.now());
      }
    }
    return messages[detail?.code ?? ""] ?? "プロフィールを保存できませんでした。";
  }

  onMount(() => {
    name = account.profile.nameSet ? account.profile.name : "";
    handle = account.profile.handle ?? "";
    avatar =
      account.profile.avatar.kind === "preset" ? account.profile.avatar.id : autoAvatar(account.id);
    const media = matchMedia("(min-width: 1024px)");
    const update = () => (desktop = media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    error = "";
    try {
      const response = await fetch("/api/account/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, avatar, ...(account.state === "member" ? { handle } : {}) }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { code?: string; limit?: string; nextAt?: number };
        } | null;
        error = errorMessage(body?.error);
        return;
      }
      close();
      await invalidateAll();
    } catch {
      error = "プロフィールを保存できませんでした。";
    } finally {
      saving = false;
    }
  }
</script>

{#snippet fields()}
  <header>
    <h2 tabindex="-1">{label}</h2>
    <Button size="icon" variant="ghost" aria-label="閉じる" disabled={saving} onclick={close}>
      ×
    </Button>
  </header>
  <form onsubmit={save}>
    <fieldset>
      <legend>アイコン</legend>
      <div class="presets">
        {#each avatarPresets as preset (preset.id)}
          <label class:selected={avatar === preset.id} data-focus-ring>
            <input
              type="radio"
              name="avatar"
              value={preset.id}
              bind:group={avatar}
              aria-label={preset.name}
            />
            <Avatar {...avatarImage({ kind: "preset", id: preset.id })} />
            {#if avatar === preset.id}<span aria-hidden="true">✓</span>{/if}
          </label>
        {/each}
      </div>
    </fieldset>
    <label class="field">
      名前
      <input type="text" name="name" bind:value={name} />
      <span class="hint">
        <span>1〜10 文字。ほかの人と同じでもかまいません</span><span>{nameLength(name)}/10</span>
      </span>
    </label>
    {#if account.state === "member"}
      <HandleField
        bind:value={handle}
        current={currentHandle}
        change={handleChange}
        {limit}
        {newHandle}
        {now}
      />
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <SheetActions>
      <footer>
        <Button disabled={saving} onclick={close}>やめる</Button>
        <Button type="submit" variant="primary" disabled={saving}>
          {newHandle ? "ID を変えて保存" : "保存する"}
        </Button>
      </footer>
    </SheetActions>
  </form>
{/snippet}

{#if desktop === true}
  <Dialog
    {label}
    close={() => {
      if (!saving) close();
    }}
    focusTarget="h2"
  >
    {@render fields()}
  </Dialog>
{:else if desktop === false}
  <Sheet
    {label}
    close={() => {
      if (!saving) close();
    }}
    focusTarget="h2"
  >
    {@render fields()}
  </Sheet>
{/if}

<style>
  header,
  footer,
  .hint {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  header,
  .hint {
    justify-content: space-between;
  }
  header h2 {
    margin: 0;
    font-size: var(--fs-heading);
    outline: none;
  }
  footer {
    justify-content: flex-end;
  }
  form,
  .field {
    display: grid;
    gap: var(--s2);
  }
  form {
    gap: var(--s3);
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .presets {
    margin-block-start: var(--s2);
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: var(--s2);
  }
  .presets label {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    border-radius: 50%;
    cursor: pointer;
    --avatar-size: min(100%, var(--profile-preset-size));
  }
  .presets label.selected {
    box-shadow: 0 0 0 var(--bw-strong) var(--c-accent);
  }
  .presets input {
    position: absolute;
    opacity: 0;
  }
  .presets span {
    position: absolute;
    inset: auto 0 0 auto;
    padding-inline: var(--s1);
    border-radius: 50%;
    background: var(--c-accent);
    color: var(--c-surface);
    font-size: var(--fs-compact);
  }
  .field input {
    width: 100%;
    min-width: 0;
    height: var(--control);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    padding-inline: var(--s2);
    font: inherit;
    background: var(--c-surface);
  }
  .hint {
    font-size: var(--fs-label);
    color: var(--c-muted);
  }
  .hint span:last-child {
    white-space: nowrap;
  }
  p {
    margin: 0;
    color: var(--c-danger);
  }
</style>
