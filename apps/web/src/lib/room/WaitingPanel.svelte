<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import Menu from "@tetraboard/ui/Menu";
  import FitText from "@tetraboard/ui/FitText";
  import type { WaitingSetting } from "#lib/games/shared/presentation.ts";
  import type { SettingsChange } from "#lib/games/shared/room-settings.ts";
  import type { RoomCommand } from "./connection";
  import { chairName, cpuLabel, type Chair, type CpuOption } from "./presentation";
  let {
    roomName,
    chairs,
    note,
    settings,
    settingsNotice,
    editSettings,
    options,
    host,
    seated,
    readySeats,
    ready,
    join,
    invite,
    inviteLabel,
    toggleNotice,
    noticeEnabled = false,
    noticePending = false,
    send,
  }: {
    roomName: string;
    chairs: readonly Chair[];
    note: string;
    settings: readonly WaitingSetting[];
    settingsNotice?: SettingsChange & { readyCleared: boolean };
    editSettings?: (event: MouseEvent) => void;
    options: readonly CpuOption[];
    host: boolean;
    seated: boolean;
    readySeats: readonly number[];
    ready: boolean;
    invite?: () => void;
    inviteLabel: string;
    toggleNotice?: () => void;
    noticeEnabled?: boolean;
    noticePending?: boolean;
    join: (seat: number) => void;
    send: (command: RoomCommand) => void;
  } = $props();
  const filled = $derived(chairs.filter((chair) => chair.kind !== "empty").length);
</script>

<section class="panel" class:two-seats={chairs.length === 2} aria-label="対局前の席">
  <h2>
    <div class="room-name"><FitText text={roomName} minimum={0} /></div>
    <span>
      {filled}/{chairs.length}人
    </span>
  </h2>
  {#if settings.length || editSettings}
    <div class="settings">
      <div class="chips">
        {#each settings as { key, label } (key)}
          <span class="chip" class:changed={settingsNotice?.changedKeys.includes(key)}>
            {label}
          </span>
        {/each}
      </div>
      {#if editSettings}
        <div class="edit">
          <Button size="small" disabled={!ready} onclick={editSettings}>設定を変える</Button>
        </div>
      {/if}
    </div>
  {/if}
  {#if settingsNotice}
    <div class="settings-notice" role="status">
      {settingsNotice.text}
      {#if seated && settingsNotice.readyCleared}<br />準備完了を外しました。{/if}
    </div>
  {:else}
    <p class="note">{note}</p>
  {/if}
  {#each chairs as chair, seat (seat)}
    {@const level = chair.kind === "cpu" ? cpuLabel(options, chair.level) : undefined}
    {@const premium = (chair?.kind === "self" || chair?.kind === "other") && chair.premium}
    <div class="row" class:mine={chair.kind === "self"}>
      <span class="number">席{seat + 1}</span>
      <Avatar
        ringSpace
        {premium}
        {...avatarImage(
          chair?.kind === "self" || chair?.kind === "other" ? chair.avatar : undefined,
        )}
        host={(chair.kind === "self" || chair.kind === "other") && chair.host}
        champion={(chair.kind === "self" || chair.kind === "other") && chair.champion}
        kind={chair.kind === "cpu" ? "cpu" : chair.kind === "empty" ? "empty" : "human"}
      />
      <div class="name">
        <FitText text={chairName(chair)} />
        <PremiumNameSuffix {premium} />
        {#if level}<span class="level">{level}</span>{/if}
      </div>
      {#if chair.kind === "empty"}
        {#if !seated}<Button size="small" disabled={!ready} onclick={() => join(seat)}>
            この席に座る
          </Button>{/if}
        {#if host && options.length}
          <Menu side="above" label="CPU の強さ" disabled={!ready}>
            {#snippet trigger(attributes)}
              <Button size="small" disabled={!ready} {...attributes}>CPU を入れる</Button>
            {/snippet}
            {#snippet children(close)}
              <div class="menu-items">
                <span>CPU の強さ</span>
                <p class="cpu-note">CPU が入った対局は戦績に数えません</p>
                {#each options as option, index (index)}
                  <Button
                    variant="menu"
                    onclick={() => {
                      close();
                      send({ type: "addCpu", seat, level: option.level });
                    }}
                  >
                    {option.label}<small>Lv{index + 1}</small>
                  </Button>
                {/each}
              </div>
            {/snippet}
          </Menu>
        {/if}
      {:else}
        {@const marked = chair.kind === "cpu" || readySeats.includes(seat)}
        {#if host && chair.kind !== "self"}
          <Button
            size="small"
            disabled={!ready}
            onclick={() =>
              send({ type: chair.kind === "cpu" ? "removeCpu" : "removePlayer", seat })}
          >
            外す
          </Button>
        {/if}
        <span
          class="ready-mark"
          class:marked
          role="img"
          aria-label={marked ? "準備完了" : "準備中"}
        >
          {#if marked}<svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="m3.5 8 3 3 6-6"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>{/if}
        </span>
      {/if}
    </div>
  {/each}
  {#if invite || (host && toggleNotice)}
    <div class="actions" class:paired={!!invite && host && !!toggleNotice}>
      {#if invite}<Button onclick={invite}>{inviteLabel}</Button>{/if}
      {#if host && toggleNotice}
        <Button
          class="notice-toggle"
          aria-pressed={noticeEnabled}
          disabled={!ready || noticePending}
          onclick={toggleNotice}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              fill={noticeEnabled ? "currentColor" : "none"}
              d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"
            />
            <path d="M10 21h4" />
          </svg>
          <FitText text={noticeEnabled ? "通知：オン" : "人が来たら通知"} minimum={0} />
        </Button>
      {/if}
    </div>
  {/if}
</section>

<style>
  .panel {
    --c-wait: rgb(255 255 255 / 62%);
    --wait-row: 46px;
    --row-avatar: 30px;
    --seat-label: 30px;
    --wait-row-min: 36px;
    --menu-width: min(100%, 248px);
    height: 100%;
    background: var(--c-wait);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-overlay);
    padding: 18px var(--s4) var(--s4);
    display: flex;
    flex-direction: column;
    --avatar-size: var(--row-avatar);
  }
  .two-seats {
    height: auto;
  }
  h2 {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--s2);
    margin: 0;
    font-size: var(--fs-heading);
    font-weight: var(--fw-strong);
  }
  .room-name {
    flex: 1;
    min-width: 0;
    --fit-base: var(--fs-heading);
  }
  h2 > span {
    color: var(--c-accent-text);
    font-size: var(--fs-count);
    white-space: nowrap;
  }
  p {
    margin: var(--s1) 0 var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  /*
   * 設定の行は見出しと説明の間に入る。四人用の板は高さが決まっているので、行を「設定を変える」の
   * 高さ（28px）に抑え、そのぶん板の上の余白を詰める（ADR 0196 の決定 5）。
   */
  .settings {
    --control-sm: 28px;
    display: flex;
    align-items: center;
    gap: var(--s1);
    margin-top: var(--s1);
  }
  .panel:has(.settings) {
    padding-top: var(--s3);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1);
    min-width: 0;
  }
  .edit {
    margin-inline-start: auto;
    flex: none;
  }
  .settings + p {
    margin-block: 2px var(--s1);
  }
  .chip {
    padding: 2px var(--s2);
    border-radius: var(--r-pill);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-small);
    white-space: nowrap;
  }
  .chip.changed {
    box-shadow: inset 0 0 0 var(--bw) var(--c-note-text);
  }
  .settings-notice {
    margin-block: 2px var(--s1);
    padding: var(--s1) var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-note-bg);
    color: var(--c-note-text);
    font-size: var(--fs-small);
  }
  .row {
    --avatar-ring-w: 1.75px;
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--s1);
    flex: 0 1 var(--wait-row);
    min-height: var(--wait-row-min);
    margin-inline: calc(-1 * var(--s2));
    padding-inline: var(--s2);
    background: rgb(255 255 255 / 90%);
    border-radius: var(--r-chip);
  }
  .row + .row {
    margin-top: 4px;
  }
  .mine {
    background: var(--c-own);
  }
  .ready-mark {
    display: grid;
    place-items: center;
    flex: none;
    width: 20px;
    height: 20px;
    border: 2px dashed var(--c-muted);
    border-radius: 50%;
  }
  .ready-mark.marked {
    color: white;
    background: var(--c-accent);
    border-color: transparent;
  }
  .name {
    min-width: 0;
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--s1);
  }
  .name :global(.box) {
    flex: 0 1 auto;
  }
  .number {
    width: var(--seat-label);
    flex: none;
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-ui);
  }
  .level {
    white-space: nowrap;
    padding: var(--s1) var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-direction);
    font-size: var(--fs-small);
    font-weight: var(--fw-ui);
  }
  /*
   * 四人用の板は高さが決まっているので、ボタンは余った高さ（margin-top: auto）で下に寄せる。
   * 余りは文字の行の高さで変わり、0 になることもある（Chrome では日本語の行が WebKit より高い）。
   * そのため、最後の席の行との間は padding で必ず空ける。2 人用の板は高さが中身に合うので、この padding だけになる。
   */
  .actions {
    margin-top: auto;
    padding-top: var(--s3);
    display: grid;
  }
  .actions.paired {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s2);
  }
  .actions.paired :global(.button) {
    padding-inline: var(--s2);
  }
  .actions :global(.notice-toggle) {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s1);
    min-width: 0;
    --fit-base: var(--fs-body);
  }
  .actions :global(.notice-toggle .box) {
    flex: 0 1 auto;
  }
  .actions :global(.notice-toggle[aria-pressed="true"]) {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    --button-hover: var(--c-accent-soft);
    --button-pressed: var(--c-accent-soft);
  }
  .actions svg {
    flex: none;
  }
  /*
   * スマホの四人用の板は盤の高さまで低くなる（ADR 0057 の決定 3）。低いときは余白と行と
   * ボタンを詰め、説明を 1 行にする。さらに低いときは説明を出さない（色や方角は始めるときに決まる）。
   */
  @container (max-height: 329px) {
    .panel,
    .panel:has(.settings) {
      padding: var(--s2) var(--s3);
      --wait-row-min: var(--control-sm);
    }
    /* 375×500 でも、外した局のチップ 3 つと「設定を変える」を 1 行に収める。 */
    .chip {
      padding-inline: var(--s1);
    }
    .edit :global(.button) {
      padding-inline: var(--s2);
    }
    .row + .row {
      margin-top: 2px;
    }
    .note {
      margin: 2px 0 6px;
      font-size: var(--fs-small);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .actions {
      padding-top: var(--s2);
      --control: var(--control-sm);
    }
  }
  @container (max-height: 290px) {
    .settings + .note {
      display: none;
    }
  }
  @container (max-height: 259px) {
    .panel {
      --control-sm: 28px;
      --row-avatar: 26px;
    }
    .note {
      display: none;
    }
  }
  .menu-items {
    display: grid;
  }
  .menu-items > span,
  .cpu-note {
    padding: var(--s1) var(--s2);
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  .cpu-note {
    margin: 0;
  }
  .menu-items small {
    color: var(--c-muted);
  }
</style>
