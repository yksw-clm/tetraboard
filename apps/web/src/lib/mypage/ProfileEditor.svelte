<script lang="ts">
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import { invalidateAll } from "$app/navigation";
  import { onMount, tick } from "svelte";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import FitText from "@tetraboard/ui/FitText";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Sheet from "@tetraboard/ui/Sheet";
  import type { Account } from "#lib/auth.ts";
  import { avatarPresets, avatarImage, type AvatarPresetId } from "#lib/profile/avatars.ts";
  import { handleLimit, newHandle, type HandleChange } from "#lib/profile/handle-quota.ts";
  import { nameLength } from "#lib/profile/rules.ts";
  import type { CropResult } from "#lib/profile/image-bytes.ts";
  import { openAvatarSource } from "#lib/profile/avatar-source.ts";
  import AvatarCrop from "./AvatarCrop.svelte";
  import HandleField from "./HandleField.svelte";
  import ProfileEditorBar from "./ProfileEditorBar.svelte";
  import ProfileTextField from "./ProfileTextField.svelte";
  import { handleLimitMessage } from "./handle-limit-message";

  type DraftImage = Exclude<CropResult, string> & { id?: string };
  type OwnImage = { id: string } | DraftImage;

  const suspensionNotice = useSuspensionNotice();
  let {
    account,
    close,
    handleChange = { windowUsed: 0, totalUsed: 0, nextAt: null, pastHandles: [] },
    avatarUploads = "closed",
    now = Date.now(),
  }: {
    account: Exclude<Account, { state: "none" }>;
    close: () => void;
    handleChange?: HandleChange;
    avatarUploads?: "open" | "closed";
    now?: number;
  } = $props();

  const uid = $props.id();
  const label = "プロフィールの編集";
  const confirmLabel = "変更を保存せずに閉じますか？";
  const uploadError = "画像を保存できませんでした。もう一度お試しください。";
  const clock = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  let name = $state("");
  let nameFocused = $state(false);
  let handle = $state("");
  let preset = $state<AvatarPresetId>(avatarPresets[0].id);
  let selected = $state<AvatarPresetId | "image">(avatarPresets[0].id);
  let own = $state<OwnImage>();
  let desktop = $state<boolean>();
  let picker = $state(false);
  let saving = $state(false);
  let reading = $state(false);
  let confirming = $state(false);
  let initial: { name: string; handle: string; selected: typeof selected };
  let error = $state("");
  let alert = $state<HTMLParagraphElement>();
  $effect(() => {
    if (error) alert?.scrollIntoView({ block: "nearest" });
  });
  let bitmap = $state.raw<ImageBitmap>();
  let active = false;
  let editor: HTMLElement;
  let fileInput = $state<HTMLInputElement>();
  let avatarButton = $state<HTMLButtonElement>();

  const currentHandle = $derived(account.profile.handle);
  const limit = $derived(handleLimit(handleChange));
  const freshHandle = $derived(newHandle(handle, currentHandle, handleChange));
  const canUpload = $derived(account.state === "member" && avatarUploads === "open");
  const showImage = $derived(!!own || canUpload || account.state === "guest");
  const presetImage = $derived(avatarImage({ kind: "preset", id: preset }));
  const ownImage = $derived(
    own &&
      ("preview" in own
        ? { image: own.preview, fallback: presetImage.image }
        : avatarImage({ kind: "image", id: own.id, fallback: preset })),
  );
  const bandImage = $derived(selected === "image" && ownImage ? ownImage : presetImage);
  const displayHandle = $derived(handle.trim().replace(/^@/, "").toLowerCase());
  const dialogLabel = $derived(bitmap ? "画像の切り抜き" : confirming ? confirmLabel : label);
  const messages: Record<string, string> = {
    invalid_name: "名前は URL や改行を含まない 1〜10 文字で入力してください。",
    reserved_name: "未設定の名前と同じ形の名前や「退会したプレイヤー」は使えません。",
    invalid_avatar: "アイコンを選んでください。",
    invalid_handle: "ID は半角の英小文字・数字・_ で 3〜20 文字で入力してください。",
    reserved_handle: "この ID は使えません。",
    handle_taken: "この ID はすでに使われています。",
    handle_requires_login: "ID を設定するにはログインしてください。",
    profile_limit: "短い間に保存が続きました。1 分ほど待ってからお試しください。",
    invalid_image: "この画像は使えません。別の画像を選んでください。",
    too_large: "画像が大きすぎます。",
    uploads_paused: "今は画像を上げられません。",
    image_requires_login: "画像を上げるにはログインしてください。",
    rate_limited: "短い間に画像のアップロードが続きました。1 分ほど待ってからお試しください。",
    image_unavailable: uploadError,
  };

  async function errorMessage(response: Response, fallback: string): Promise<string> {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; limit?: string; nextAt?: number };
    } | null;
    const detail = body?.error;
    if (detail?.code === "account_suspended" && suspensionNotice) {
      close();
      suspensionNotice.rejected("いまはプロフィールを変えられません");
      return "";
    }
    if (detail?.code === "handle_change_limited") {
      if (detail.limit === "total") return handleLimitMessage({ limit: "total" }, now);
      if (detail.limit === "window" && typeof detail.nextAt === "number") {
        return handleLimitMessage({ limit: "window", nextAt: detail.nextAt }, Date.now());
      }
    }
    if (detail?.code === "image_limit") {
      const retryAfter = Number(response.headers.get("Retry-After"));
      const rule = "画像を上げられるのは 24 時間に 5 回までです。";
      return retryAfter > 0 && Number.isFinite(retryAfter)
        ? rule + `${clock.format(Date.now() + retryAfter * 1000)}からまた上げられます。`
        : rule;
    }
    return messages[detail?.code ?? ""] ?? fallback;
  }

  onMount(() => {
    active = true;
    name = account.profile.nameSet ? account.profile.name : "";
    handle = account.profile.handle ?? "";
    const avatar = account.profile.avatar;
    preset = avatar.kind === "preset" ? avatar.id : avatar.fallback;
    if (account.state === "member" && avatar.kind === "image") own = { id: avatar.id };
    selected = own ? "image" : preset;
    initial = { name, handle, selected };

    const media = matchMedia("(min-width: 1024px)");
    const update = () => (desktop = media.matches);
    update();
    media.addEventListener("change", update);
    return () => {
      active = false;
      bitmap?.close();
      media.removeEventListener("change", update);
    };
  });

  async function focusSelected() {
    await tick();
    editor?.querySelector<HTMLInputElement>('input[name="avatar"]:checked')?.focus();
  }

  function togglePicker() {
    picker = !picker;
    if (picker) void focusSelected();
  }

  async function readFile(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !canUpload || reading || saving) return;
    error = "";
    reading = true;
    try {
      const decoded = await openAvatarSource(file);
      if (typeof decoded === "string") {
        error =
          decoded === "file_size"
            ? "画像のファイルが大きすぎます。小さいファイルを選んでください。"
            : "画像の寸法が大きすぎます。小さくしてから選んでください。";
        return;
      }
      if (!active || confirming) {
        decoded.close();
        return;
      }
      bitmap = decoded;
      await tick();
      editor?.closest("dialog")?.scrollTo(0, 0);
      editor?.querySelector("h2")?.focus({ preventScroll: true });
    } catch {
      error = "この画像は読めません";
    } finally {
      reading = false;
    }
  }

  function finishCrop() {
    bitmap?.close();
    bitmap = undefined;
  }

  async function back() {
    finishCrop();
    await tick();
    avatarButton?.focus();
  }

  function useCrop(result: DraftImage, source: ImageBitmap) {
    if (bitmap !== source) return;
    finishCrop();
    own = result;
    selected = "image";
    picker = true;
    void focusSelected();
  }

  function removeImage() {
    own = undefined;
    selected = preset;
    void focusSelected();
  }

  // 変えたまま × や Esc で閉じるときは、同じシートの中で確かめる（ADR 0115）。
  function dismiss() {
    if (saving) return;
    if (bitmap) void back();
    else if (confirming) void resumeEditing();
    else if (
      name !== initial.name ||
      handle !== initial.handle ||
      selected !== initial.selected ||
      (selected === "image" && own && "blob" in own)
    )
      void confirmDismiss();
    else close();
  }

  async function confirmDismiss() {
    confirming = true;
    await tick();
    editor?.querySelector<HTMLButtonElement>(".keep-editing")?.focus();
  }

  async function resumeEditing() {
    confirming = false;
    await tick();
    editor?.querySelector("h2")?.focus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving || reading) return;
    saving = true;
    error = "";
    let failure = "プロフィールを保存できませんでした。";
    try {
      if (await suspensionNotice?.block("いまはプロフィールを変えられません")) {
        close();
        return;
      }
      const image = selected === "image" ? own : undefined;
      if (image && "blob" in image && !image.id) {
        failure = uploadError;
        const uploaded = await fetch("/api/account/images/avatars", {
          method: "POST",
          headers: { "Content-Type": image.blob.type },
          body: image.blob,
        });
        if (!uploaded.ok) {
          error = await errorMessage(
            uploaded,
            uploaded.status === 404 ? messages.uploads_paused! : failure,
          );
          return;
        }
        const result: { id?: string } = await uploaded.json();
        if (!result.id) throw new Error("Missing image ID");
        image.id = result.id;
        failure = "プロフィールを保存できませんでした。";
      }
      const response = await fetch("/api/account/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          avatar: preset,
          ...(account.state === "member" ? { handle, image: image?.id ?? null } : {}),
        }),
      });
      if (!response.ok) {
        error = await errorMessage(response, failure);
        return;
      }
      close();
      await invalidateAll();
    } catch {
      error = failure;
    } finally {
      saving = false;
    }
  }
</script>

{#snippet camera()}
  <svg
    viewBox="0 0 24 24"
    width="100%"
    height="100%"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linejoin="round"
  >
    <path d="M3 7h4l2-3h6l2 3h4v13H3z" />
    <circle cx="12" cy="13" r="4" />
  </svg>
{/snippet}

{#snippet content()}
  <div class="editor" bind:this={editor}>
    {#if bitmap}
      <AvatarCrop {bitmap} {back} done={useCrop} />
    {:else if confirming}
      <h2 class="confirm-title" id="{uid}-confirm">{confirmLabel}</h2>
      <div class="confirm-actions">
        <Button
          class="keep-editing"
          variant="primary"
          aria-describedby="{uid}-confirm"
          onclick={resumeEditing}
        >
          編集に戻る
        </Button>
        <Button onclick={close}>閉じる</Button>
      </div>
    {:else}
      <form onsubmit={save}>
        <ProfileEditorBar title={label} {dismiss} busy={saving}>
          {#snippet children(holdInputFocus)}
            <Button
              type="submit"
              size="small"
              variant="primary"
              disabled={saving || reading}
              onpointerdown={holdInputFocus}
            >
              {freshHandle ? "ID を変えて保存" : "保存"}
            </Button>
          {/snippet}
        </ProfileEditorBar>
        <div class="band">
          <GreenBand compact>
            <div class="identity">
              <button
                type="button"
                class="avatar"
                aria-label="アイコンを変える"
                aria-expanded={picker}
                aria-controls={picker ? `${uid}-picker` : undefined}
                disabled={saving}
                onclick={togglePicker}
                bind:this={avatarButton}
              >
                <Avatar {...bandImage} />
                <span class="camera">{@render camera()}</span>
              </button>
              <div class="who">
                <strong><FitText text={name.trim() || "名前"} /></strong>
                {#if account.state === "guest"}
                  <span class="chip">ゲスト</span>
                {:else if displayHandle}
                  <span>@{displayHandle}</span>
                {/if}
              </div>
            </div>
          </GreenBand>
        </div>
        <input type="file" accept="image/*" hidden bind:this={fileInput} onchange={readFile} />
        {#if picker}
          <section class="picker" id={`${uid}-picker`} aria-labelledby={`${uid}-picker-title`}>
            <div class="picker-head">
              <h3 id={`${uid}-picker-title`}>アイコン</h3>
              {#if own}
                <div class="picker-actions">
                  {#if canUpload}<Button
                      size="small"
                      variant="ghost"
                      disabled={saving || reading}
                      onclick={() => fileInput?.click()}
                    >
                      別の画像
                    </Button>{/if}
                  <Button
                    size="small"
                    variant="ghost"
                    disabled={saving || reading}
                    onclick={removeImage}
                  >
                    画像を外す
                  </Button>
                </div>
              {/if}
            </div>
            <div
              class="tiles"
              style:--columns={showImage ? 7 : 6}
              role="radiogroup"
              aria-labelledby={`${uid}-picker-title`}
            >
              {#if ownImage}
                <label class="tile" class:selected={selected === "image"}>
                  <input
                    type="radio"
                    name="avatar"
                    value="image"
                    bind:group={selected}
                    disabled={saving}
                    aria-label="自分の画像"
                  />
                  <Avatar {...ownImage} />
                  {#if selected === "image"}<span class="mark" aria-hidden="true">✓</span>{/if}
                </label>
              {:else if showImage}
                <button
                  class="tile upload"
                  type="button"
                  aria-label="画像を選ぶ"
                  disabled={!canUpload || saving || reading}
                  onclick={() => fileInput?.click()}
                >
                  <span>{@render camera()}</span>画像
                </button>
              {/if}
              {#each avatarPresets as choice (choice.id)}
                <label class="tile" class:selected={selected === choice.id}>
                  <input
                    type="radio"
                    name="avatar"
                    value={choice.id}
                    bind:group={selected}
                    onchange={() => (preset = choice.id)}
                    disabled={saving}
                    aria-label={choice.name}
                  />
                  <Avatar {...avatarImage({ kind: "preset", id: choice.id })} />
                  {#if selected === choice.id}<span class="mark" aria-hidden="true">✓</span>{/if}
                </label>
              {/each}
            </div>
          </section>
        {/if}
        <div class="fields" inert={saving}>
          <ProfileTextField
            id={`${uid}-name`}
            label="名前"
            counter={nameFocused ? `${nameLength(name.trim())}/10` : undefined}
          >
            <input
              id={`${uid}-name`}
              type="text"
              name="name"
              bind:value={name}
              onfocus={() => (nameFocused = true)}
              onblur={() => (nameFocused = false)}
              aria-describedby={nameFocused ? `${uid}-name-help` : undefined}
            />
          </ProfileTextField>
          {#if nameFocused}<p class="help" id={`${uid}-name-help`}>
              1〜10 文字。ほかの人と同じでもかまいません
            </p>{/if}
          {#if account.state === "member"}
            <HandleField
              bind:value={handle}
              current={currentHandle}
              change={handleChange}
              {limit}
              newHandle={freshHandle}
              {now}
            />
          {:else}
            <p class="help">
              ログインすると、自分の画像と ID を使えます。 <a href="/login">ログイン</a>
            </p>
          {/if}
          {#if error}<p class="error" role="alert" bind:this={alert}>{error}</p>{/if}
        </div>
      </form>
    {/if}
  </div>
{/snippet}

{#if desktop}
  <Dialog
    label={dialogLabel}
    close={dismiss}
    busy={saving}
    focusTarget={confirming ? ".keep-editing" : "h2"}
  >
    {@render content()}
  </Dialog>
{:else if desktop === false}
  <Sheet
    label={dialogLabel}
    close={dismiss}
    busy={saving}
    focusTarget={confirming ? ".keep-editing" : "h2"}
  >
    {@render content()}
  </Sheet>
{/if}

<style>
  .confirm-title {
    margin: 0 0 var(--s4);
    font-size: var(--fs-body);
  }
  .confirm-actions {
    display: flex;
    justify-content: end;
    gap: var(--s2);
  }
  :global(dialog):has(> .editor) {
    scroll-padding-top: calc(var(--control) + var(--s4));
  }
  @media (min-width: 1024px) {
    :global(dialog):has(> .editor) {
      --dialog-width: 440px;
    }
  }
  .band {
    margin-inline: calc(-1 * var(--s4));
  }
  .identity {
    display: flex;
    align-items: center;
    gap: var(--s4);
  }
  .avatar {
    position: relative;
    flex: none;
    display: grid;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    cursor: pointer;
    --avatar-size: var(--mypage-avatar);
  }
  .avatar[aria-expanded="true"] {
    box-shadow: 0 0 0 3px var(--c-lobby-lime);
  }
  .camera {
    position: absolute;
    right: -2px;
    bottom: -2px;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 5px;
    border: 2px solid var(--c-lobby-green-dark);
    border-radius: 50%;
    background: var(--c-surface);
    color: var(--c-accent);
  }
  .who {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    flex: 1;
  }
  .who strong {
    --fit-base: var(--fs-lobby-greeting);
    font-size: var(--fs-lobby-greeting);
  }
  .who span {
    overflow-wrap: anywhere;
    font-size: var(--fs-label);
    color: var(--c-mypage-profile-note);
  }
  .chip {
    justify-self: start;
    padding-inline: var(--s2);
    border-radius: var(--r-pill);
    background: var(--c-lobby-panel);
    border: var(--bw) solid var(--c-lobby-panel-border);
  }
  .picker {
    display: grid;
    gap: var(--s3);
    margin-inline: calc(-1 * var(--s4));
    padding: var(--s3) var(--s4) var(--s4);
    background: var(--c-row);
    border-bottom: var(--bw) solid var(--c-border);
  }
  .picker-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--control-sm);
  }
  .picker-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
  }
  h3 {
    margin: 0;
    font-size: var(--fs-note);
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    gap: var(--s2);
    justify-items: center;
  }
  .tile {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    max-width: 56px;
    aspect-ratio: 1;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    cursor: pointer;
    --avatar-size: 100%;
  }
  .tile input {
    position: absolute;
    z-index: 1;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }
  .tile.selected {
    box-shadow:
      0 0 0 var(--bw-strong) var(--c-surface),
      0 0 0 calc(2 * var(--bw-strong)) var(--c-accent);
  }
  .tile:has(input:focus-visible) {
    outline: var(--bw-strong) solid var(--focus-color);
    outline-offset: 5px;
  }
  .upload {
    align-content: center;
    border: var(--bw-strong) dashed var(--c-border);
    color: var(--c-accent-text);
    font-size: var(--fs-compact);
    font-weight: var(--fw-strong);
  }
  .upload:disabled {
    opacity: var(--disabled-opacity);
    cursor: default;
  }
  .upload span {
    width: min(18px, 50%);
    aspect-ratio: 1;
    display: grid;
  }
  .mark {
    position: absolute;
    right: -2px;
    bottom: -2px;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border: 2px solid var(--c-surface);
    border-radius: 50%;
    background: var(--c-accent);
    color: var(--c-surface);
    font-size: var(--fs-compact);
    pointer-events: none;
  }
  .fields {
    display: grid;
    gap: var(--s3);
    padding-top: var(--s4);
  }
  .help,
  .error {
    margin: 0;
    font-size: var(--fs-label);
    color: var(--c-muted);
  }
  .error {
    color: var(--c-danger);
  }
  .help a {
    color: var(--c-accent);
    font-weight: 700;
  }
</style>
