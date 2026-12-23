<script lang="ts">
  import { isAccountChanged, useShownAccount } from "#lib/shown-account.ts";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import { invalidateAll } from "$app/navigation";
  import { onMount, tick } from "svelte";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import FitText from "@tetraboard/ui/FitText";
  import CoverBand from "#lib/players/CoverBand.svelte";
  import ProfileMessage from "#lib/players/ProfileMessage.svelte";
  import { messageLength, PROFILE_MESSAGE_MAX, type ProfileDetails } from "#lib/profile/details.ts";
  import FavoriteGamesField from "./FavoriteGamesField.svelte";
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import PremiumBadge from "#lib/premium/PremiumBadge.svelte";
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

  const shownAccount = useShownAccount();
  type DraftImage = Exclude<CropResult, string> & { id?: string };
  type OwnImage = { id: string } | DraftImage;

  const suspensionNotice = useSuspensionNotice();
  let {
    account,
    details,
    close,
    handleChange = { windowUsed: 0, totalUsed: 0, nextAt: null, pastHandles: [] },
    avatarUploads = "closed",
    cover = null,
    coverUploads = "closed",
    premium = false,
    coverEntry = false,
    hasSelectedCover = false,
    now = Date.now(),
  }: {
    account: Exclude<Account, { state: "none" }>;
    details?: ProfileDetails;
    close: () => void;
    handleChange?: HandleChange;
    avatarUploads?: "open" | "closed";
    cover?: string | null;
    coverUploads?: "open" | "closed";
    premium?: boolean;
    coverEntry?: boolean;
    hasSelectedCover?: boolean;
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
  let message = $state("");
  let messageFocused = $state(false);
  let favoriteGames = $state<string[]>([]);
  const previewMessage = $derived(message.trim());
  const messageCount = $derived(messageLength(message));
  const messageOver = $derived(messageCount - PROFILE_MESSAGE_MAX);
  let preset = $state<AvatarPresetId>(avatarPresets[0].id);
  let selected = $state<AvatarPresetId | "image">(avatarPresets[0].id);
  let own = $state<OwnImage>();
  let desktop = $state<boolean>();
  let picker = $state(false);
  let saving = $state(false);
  let accountChanged = $state(false);
  let reading = $state(false);
  let confirming = $state(false);
  let initial: {
    name: string;
    handle: string;
    selected: typeof selected;
    message: string;
    favoriteGames: string[];
  };
  let error = $state("");
  let alert = $state<HTMLParagraphElement>();
  $effect(() => {
    if (error) alert?.scrollIntoView({ block: "nearest" });
  });
  let cropKind = $state<"avatar" | "cover">("avatar");
  let bitmap = $state.raw<ImageBitmap>();
  let coverChange = $state<DraftImage | null>();
  let coverInput = $state<HTMLInputElement>();
  let coverButton = $state<HTMLButtonElement>();
  let active = false;
  let editor: HTMLElement;
  let fileInput = $state<HTMLInputElement>();
  let avatarButton = $state<HTMLButtonElement>();

  const canUploadCover = $derived(account.state === "member" && premium && coverUploads === "open");
  const hasCover = $derived(
    coverChange === undefined ? hasSelectedCover || cover !== null : coverChange !== null,
  );
  const shownCover = $derived(premium && coverChange === undefined ? cover : null);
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
  const dialogLabel = $derived(
    bitmap
      ? cropKind === "cover"
        ? "カバー画像の位置"
        : "画像の切り抜き"
      : confirming
        ? confirmLabel
        : label,
  );
  const messages: Record<string, string> = {
    invalid_name: "名前は URL や改行を含まない 1〜10 文字で入力してください。",
    reserved_name: "未設定の名前と同じ形の名前や「退会したプレイヤー」は使えません。",
    invalid_avatar: "アイコンを選んでください。",
    invalid_handle: "ID は半角の英小文字・数字・_ で 3〜20 文字で入力してください。",
    reserved_handle: "この ID は使えません。",
    handle_taken: "この ID はすでに使われています。",
    handle_requires_login: "ID を設定するにはログインしてください。",
    invalid_message: "ひとことは URL や改行を含まない 30 文字までで入力してください。",
    invalid_favorite_games: "好きなゲームを選び直してください。",
    details_require_login: "ひとことと好きなゲームを設定するにはログインしてください。",
    profile_limit: "短い間に保存が続きました。1 分ほど待ってからお試しください。",
    invalid_image: "この画像は使えません。別の画像を選んでください。",
    too_large: "画像が大きすぎます。",
    uploads_paused: "今は画像を上げられません。",
    image_requires_login: "画像を上げるにはログインしてください。",
    rate_limited: "短い間に画像のアップロードが続きました。1 分ほど待ってからお試しください。",
    image_unavailable: uploadError,
    premium_required: "カバー画像を設定するには Premium が必要です。",
  };

  async function errorMessage(
    response: Response,
    fallback: string,
    upload?: "avatars" | "covers",
  ): Promise<string> {
    if (await isAccountChanged(response)) {
      accountChanged = true;
      return "ほかの画面でアカウントが替わりました。閉じると表示を新しくします。";
    }
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; limit?: string; nextAt?: number };
    } | null;
    const detail = body?.error;
    if (upload === "covers" || (upload === undefined && detail?.code === "premium_required")) {
      coverChange = undefined;
    }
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
      const subject = upload === "covers" ? "カバー画像" : "アイコン";
      const rule = `${subject}は 24 時間に 5 回まで上げられます。`;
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
    if (account.state === "member") {
      message = details?.message ?? "";
      favoriteGames = details?.favoriteGames.slice() ?? [];
    }
    initial = {
      name,
      handle,
      selected,
      message: message.trim(),
      favoriteGames: favoriteGames.slice(),
    };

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

  async function readFile(
    event: Event & { currentTarget: HTMLInputElement },
    kind: "avatar" | "cover",
  ) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !(kind === "cover" ? canUploadCover : canUpload) || reading || saving) return;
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
      cropKind = kind;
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
    if (cropKind === "cover") focusCoverAction();
    else avatarButton?.focus();
  }

  function focusCoverAction() {
    (coverButton ?? editor?.querySelector("h2"))?.focus();
  }

  async function resetCover(change: null | undefined) {
    coverChange = change;
    await tick();
    focusCoverAction();
  }

  function useCrop(result: DraftImage, source: ImageBitmap) {
    if (bitmap !== source) return;
    if (cropKind === "cover") {
      coverChange = result;
      void back();
      return;
    }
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
      previewMessage !== initial.message ||
      favoriteGames.length !== initial.favoriteGames.length ||
      favoriteGames.some((id, index) => id !== initial.favoriteGames[index]) ||
      selected !== initial.selected ||
      coverChange !== undefined ||
      (selected === "image" && own && "blob" in own)
    )
      void confirmDismiss();
    else void closeEditor();
  }

  async function closeEditor() {
    if (saving) return;
    if (accountChanged) {
      saving = true;
      await invalidateAll().catch(() => {});
    }
    close();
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
    if (saving || reading || accountChanged || messageOver > 0) return;
    const headers = shownAccount.headers();
    saving = true;
    error = "";
    let failure = "プロフィールを保存できませんでした。";
    try {
      if (await suspensionNotice?.block("いまはプロフィールを変えられません")) {
        close();
        return;
      }
      const image = selected === "image" ? own : undefined;
      for (const [draft, kind] of [
        [image, "avatars"],
        [coverChange, "covers"],
      ] as const) {
        if (!draft || !("blob" in draft) || draft.id) continue;
        failure = uploadError;
        const uploaded = await fetch(`/api/account/images/${kind}`, {
          method: "POST",
          headers: { "Content-Type": draft.blob.type, ...headers },
          body: draft.blob,
        });
        if (!uploaded.ok) {
          error = await errorMessage(
            uploaded,
            uploaded.status === 404 ? messages.uploads_paused! : failure,
            kind,
          );
          return;
        }
        const result: { id?: string } = await uploaded.json();
        if (!result.id) throw new Error("Missing image ID");
        draft.id = result.id;
        failure = "プロフィールを保存できませんでした。";
      }
      const response = await fetch("/api/account/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
          name,
          avatar: preset,
          cover: coverChange === null ? null : coverChange?.id,
          ...(account.state === "member"
            ? {
                handle,
                image: image?.id ?? null,
                message: previewMessage ? message : null,
                favoriteGames,
              }
            : {}),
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
      <AvatarCrop {bitmap} kind={cropKind} {back} done={useCrop} />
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
        <Button onclick={closeEditor} disabled={saving}>閉じる</Button>
      </div>
    {:else}
      <form onsubmit={save}>
        <ProfileEditorBar title={label} {dismiss} busy={saving}>
          {#snippet children(holdInputFocus)}
            <Button
              type="submit"
              size="small"
              variant="primary"
              disabled={saving || reading || accountChanged || messageOver > 0}
              onpointerdown={holdInputFocus}
            >
              {freshHandle ? "ID を変えて保存" : "保存"}
            </Button>
          {/snippet}
        </ProfileEditorBar>
        {#snippet avatar()}
          <button
            type="button"
            class="avatar avatar-frame"
            aria-label="アイコンを変える"
            aria-expanded={picker}
            aria-controls={picker ? `${uid}-picker` : undefined}
            disabled={saving}
            onclick={togglePicker}
            bind:this={avatarButton}
          >
            <Avatar ringSpace {premium} {...bandImage} />
            <span class="camera">{@render camera()}</span>
          </button>
        {/snippet}
        {#snippet details()}
          <h1 class="name">
            <FitText text={name.trim() || "名前"} wrap /><PremiumNameSuffix {premium} />
          </h1>
          {#if account.state === "guest"}
            <span class="chip handle">ゲスト</span>
          {:else if displayHandle}
            <span class="handle">@{displayHandle}</span>
          {/if}
          {#if previewMessage}<ProfileMessage message={previewMessage} />{/if}
        {/snippet}
        {#snippet coverActions()}
          {#if premium}
            {#if canUploadCover}
              <button
                type="button"
                class="cover-action"
                disabled={saving || reading}
                bind:this={coverButton}
                onclick={() => coverInput?.click()}
              >
                {@render camera()}{hasCover ? "カバーを変える" : "カバーを追加"}
              </button>
            {/if}
            {#if hasCover}
              <button
                type="button"
                class="cover-action"
                disabled={saving || reading}
                onclick={() => resetCover(coverChange ? undefined : null)}
              >
                {coverChange ? "取り消す" : "外す"}
              </button>
            {/if}
          {:else if coverEntry}
            <a class="cover-action" href="/premium">
              {@render camera()}カバー画像<PremiumBadge --premium-badge-font-size="11px" />
            </a>
          {/if}
        {/snippet}
        <div class="band">
          <CoverBand
            cover={shownCover}
            preview={premium ? coverChange?.preview : undefined}
            topActions
            {avatar}
            {details}
            actions={(premium ? canUploadCover || hasCover : coverEntry) ? coverActions : undefined}
          />
        </div>
        {#if !premium && (hasCover || coverEntry)}
          <p class="cover-note">
            {#if hasCover}
              <span>Premium が切れたので、カバー画像は隠れています。</span>
              <button
                type="button"
                class="note-action"
                disabled={saving || reading}
                onclick={() => resetCover(null)}
              >
                外す
              </button>
            {:else}
              <span>カバー画像は Premium の特典です。</span>
              <a class="note-action" href="/premium">くわしく</a>
            {/if}
          </p>
        {/if}
        <input
          type="file"
          accept="image/*"
          hidden
          bind:this={fileInput}
          onchange={(event) => readFile(event, "avatar")}
        />
        {#if canUploadCover}
          <input
            type="file"
            accept="image/*"
            hidden
            bind:this={coverInput}
            onchange={(event) => readFile(event, "cover")}
          />
        {/if}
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
            <ProfileTextField
              id={`${uid}-message`}
              label="ひとこと"
              counter={messageFocused || messageOver > 0
                ? `${messageCount}/${PROFILE_MESSAGE_MAX}`
                : undefined}
              invalid={messageOver > 0}
            >
              <input
                id={`${uid}-message`}
                type="text"
                name="message"
                placeholder="プレイヤーページに出す一文"
                bind:value={message}
                onfocus={() => (messageFocused = true)}
                onblur={() => (messageFocused = false)}
                aria-invalid={messageOver > 0 || undefined}
                aria-describedby={messageFocused || messageOver > 0
                  ? `${uid}-message-help`
                  : undefined}
              />
            </ProfileTextField>
            {#if messageOver > 0}
              <p class="error" id={`${uid}-message-help`}>
                30 文字までです。あと {messageOver} 文字けずってください
              </p>
            {:else if messageFocused}
              <p class="help" id={`${uid}-message-help`}>
                30 文字まで。URL と改行は使えません。だれでも見られます
              </p>
            {/if}
            <FavoriteGamesField bind:value={favoriteGames} />
          {:else}
            <p class="help">
              ログインすると、自分の画像と ID、ひとこと、好きなゲームを使えます。
              <a href="/login">ログイン</a>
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
  .camera::before {
    content: "";
    position: absolute;
    inset: -10px;
  }
  .name {
    --fit-base: var(--fs-lobby-greeting);
    display: flex;
    align-items: center;
    gap: var(--s1);
    margin: 0;
    font-size: var(--fs-lobby-greeting);
  }
  .handle {
    overflow-wrap: anywhere;
    font-size: var(--fs-label);
    color: var(--c-mypage-profile-note);
  }
  .cover-action {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    min-width: 44px;
    min-height: 44px;
    padding: var(--s1) var(--s3);
    border: var(--bw) solid rgb(255 255 255 / 90%);
    border-radius: var(--r-pill);
    background: rgb(0 0 0 / 78%);
    color: white;
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
    text-decoration: none;
    cursor: pointer;
  }
  .cover-action :global(svg) {
    width: 16px;
    height: 16px;
  }
  .cover-note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--s1);
    margin: 0 calc(-1 * var(--s4));
    padding-inline: var(--s4);
    border-bottom: var(--bw) solid var(--c-border);
    background: var(--c-row);
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .note-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    padding-inline: var(--s1);
    border: 0;
    background: none;
    color: var(--c-accent-text);
    font: inherit;
    font-weight: var(--fw-strong);
    text-decoration: underline;
    cursor: pointer;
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
