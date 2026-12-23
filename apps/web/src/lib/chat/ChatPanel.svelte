<script lang="ts">
  import { observeResize } from "@tetraboard/ui/observe-resize";
  import {
    CHAT_TEXT_MAX,
    graphemeLength,
    parseChatText,
    type ChatMessage,
    type ChatStampId,
  } from "@tetraboard/realtime-api";
  import Button from "@tetraboard/ui/Button";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import Menu from "@tetraboard/ui/Menu";
  import { LEAVING_TEXT, ROOM_CLOSED_TEXT } from "#lib/room/presentation.ts";
  import { chatStampOrder, chatStamps } from "./stamps.ts";
  import type { GreetingStamp } from "./greeting.ts";

  let {
    messages,
    players,
    playerId,
    ready,
    closed = false,
    leaving = false,
    seated,
    chatError = "",
    cooldown = false,
    chat,
    stamp,
    greeting,
    sendGreeting,
    hiddenSenders = [],
    hideSender,
    unhideSender,
    report,
  }: {
    messages: readonly ChatMessage[];
    players?: ReadonlyMap<string, PlayerProfile>;
    playerId?: string;
    ready: boolean;
    /** ルームが閉じたか。閉じたら、つなぎ直しを待つ文の代わりに閉じたことを出す。 */
    closed?: boolean;
    /** 退室の途中か。書く欄の代わりに「退室しています…」を出す（ADR 0162）。 */
    leaving?: boolean;
    seated: boolean;
    chatError?: string;
    cooldown?: boolean;
    chat?: (text: string) => boolean | Promise<boolean>;
    stamp?: (id: ChatStampId) => boolean | Promise<boolean>;
    greeting?: { stamp: GreetingStamp; sent: boolean };
    sendGreeting?: (id: GreetingStamp) => boolean | Promise<boolean | undefined>;
    hiddenSenders?: readonly string[];
    hideSender?: (playerId: string) => void;
    unhideSender?: (playerId: string) => void;
    report: (message: ChatMessage) => void;
  } = $props();
  const clock = new Intl.DateTimeFormat("ja", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  let draft = $state("");
  let validation = $state("");
  let log = $state<HTMLOListElement>();
  let followLog = true;
  const length = $derived(graphemeLength(draft));
  const rows = $derived.by(() => {
    const hidden = new Set(hiddenSenders);
    const grouped: { message: ChatMessage; hiddenCount: number }[] = [];
    for (const message of messages) {
      const isHidden = hidden.has(message.playerId);
      const previous = grouped.at(-1);
      if (isHidden && previous?.message.playerId === message.playerId) previous.hiddenCount++;
      else grouped.push({ message, hiddenCount: isHidden ? 1 : 0 });
    }
    return grouped;
  });

  function scrollToLatest() {
    if (log && followLog) log.scrollTop = log.scrollHeight;
  }

  // 100 件に達すると数は変わらないので、最後の発言で追う。
  const latestId = $derived(messages.at(-1)?.id);
  $effect(() => {
    if (latestId !== undefined) scrollToLatest();
  });

  $effect(() => {
    if (!log) return;
    return observeResize(log, scrollToLatest);
  });

  async function sendText() {
    if (cooldown) return;
    const original = draft;
    const text = parseChatText(original);
    if (text === null) {
      validation = "100 字までの、URL を含まない文を送れます。";
      return;
    }
    if ((await chat?.(text)) && draft === original) draft = "";
  }
</script>

<div class="panel">
  <ol
    bind:this={log}
    onscroll={({ currentTarget: list }) => {
      if (list.clientHeight > 0) {
        followLog = list.scrollHeight - list.clientHeight - list.scrollTop <= 1;
      }
    }}
    aria-label="チャットのログ"
    aria-live="polite"
    aria-relevant="additions"
    class="log"
  >
    {#if messages.length === 0}
      <li class="notice">まだ発言はありません。</li>
    {/if}
    {#each rows as { message, hiddenCount } (message.id)}
      {@const { name, avatar, premium } = playerProfile(message.playerId, players)}
      {@const label = name + "の発言のメニュー"}
      <li class="message" class:own={message.playerId === playerId} class:hidden={hiddenCount > 0}>
        <div class="byline">
          <span class="sender">
            <Avatar ringSpace {premium} {...avatarImage(avatar)} />
            <strong><FitText text={name} /></strong>
          </span>
          {#if hiddenCount > 0}
            <span class="hidden-count">
              {hiddenCount === 1 ? "隠しています" : `${hiddenCount} 件を隠しています`}
            </span>
          {:else}
            <time datetime={new Date(message.sentAt).toISOString()}>
              {clock.format(message.sentAt)}
            </time>
          {/if}
          {#if message.playerId !== playerId}
            <div class="actions">
              <Menu side="below" {label}>
                {#snippet trigger(attributes)}
                  <button class="report" type="button" aria-label={label} {...attributes}>
                    …
                  </button>
                {/snippet}
                {#snippet children(close)}
                  {#if hiddenCount > 0}
                    <Button
                      variant="menu"
                      onclick={() => {
                        close(true);
                        unhideSender?.(message.playerId);
                      }}
                    >
                      隠すのをやめる
                    </Button>
                  {:else}
                    <Button
                      variant="menu"
                      onclick={() => {
                        close(true);
                        hideSender?.(message.playerId);
                      }}
                    >
                      この人の発言を隠す
                    </Button>
                    <Button
                      variant="menu"
                      onclick={() => {
                        close(true);
                        report(message);
                      }}
                    >
                      通報する
                    </Button>
                  {/if}
                {/snippet}
              </Menu>
            </div>
          {/if}
        </div>
        {#if hiddenCount === 0}
          <p class="body">
            {#if message.kind === "stamp"}
              <span class="emoji">{chatStamps[message.stamp].emoji}</span>
              {chatStamps[message.stamp].label}
            {:else}
              {message.text}
            {/if}
          </p>
        {/if}
      </li>
    {/each}
  </ol>
  {#if ready && seated}
    {#if greeting}
      {@const { emoji, label } = chatStamps[greeting.stamp]}
      <button
        type="button"
        class="greeting"
        class:sent={greeting.sent}
        aria-label={greeting.sent ? label + "（送りました）" : label}
        disabled={cooldown || greeting.sent}
        onclick={async () => {
          if (await sendGreeting?.(greeting.stamp)) validation = "";
        }}
      >
        <span class="emoji" aria-hidden="true">{greeting.sent ? "✓" : emoji}</span>
        {label}
      </button>
    {/if}
    <div class="stamps">
      {#each chatStampOrder as id (id)}
        {@const { emoji, label } = chatStamps[id]}
        <button
          type="button"
          aria-label={label}
          title={label}
          disabled={cooldown}
          onclick={async () => {
            if (await stamp?.(id)) validation = "";
          }}
        >
          {emoji}
        </button>
      {/each}
    </div>
    {#if validation || chatError}<p class="error" role="status">{validation || chatError}</p>{/if}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        sendText();
      }}
    >
      <input
        aria-label="メッセージ"
        placeholder="メッセージ"
        enterkeyhint="send"
        bind:value={draft}
        oninput={() => (validation = "")}
        onkeydown={(event) => {
          if (event.key === "Enter" && (event.isComposing || event.keyCode === 229))
            event.preventDefault();
        }}
      />
      <Button
        variant="primary"
        size="small"
        type="submit"
        disabled={cooldown || draft.trim() === ""}
      >
        送信
      </Button>
      {#if length > 90}
        <p class="remaining" class:error={length > CHAT_TEXT_MAX}>
          残り {CHAT_TEXT_MAX - length} 字
        </p>
      {/if}
    </form>
  {:else}
    {#if chatError}<p class="error" role="status">{chatError}</p>{/if}
    <p class="notice">
      {leaving
        ? LEAVING_TEXT
        : closed
          ? ROOM_CLOSED_TEXT
          : ready
            ? "席に着いている人だけが書けます。"
            : "接続を待っています。"}
    </p>
  {/if}
</div>

<style>
  strong {
    min-width: 0;
  }
  .panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    gap: var(--s2);
    padding: var(--s2);
    font-size: var(--fs-body);
  }
  .log {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .message {
    margin-block-end: var(--s1);
    padding: var(--s2);
    border-radius: var(--r-button);
    background: var(--c-row);
  }
  .own {
    background: var(--c-own);
  }
  .hidden {
    padding-block: var(--s1);
  }
  .sender {
    display: flex;
    align-items: center;
    gap: var(--s1);
    min-width: 0;
  }
  .hidden .sender {
    opacity: var(--eliminated-opacity);
  }
  p {
    margin: 0;
  }
  .byline {
    --avatar-size: var(--s5);
    --fit-base: var(--fs-label);
    display: flex;
    align-items: center;
    gap: var(--s1);
    overflow-wrap: anywhere;
    font-size: var(--fs-label);
  }
  time,
  .hidden-count {
    flex: none;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .actions {
    --menu-width: max-content;
    position: relative;
    flex: none;
    margin-inline-start: auto;
  }
  .report {
    min-width: var(--chat-report-size);
    min-height: var(--chat-report-size);
    border: 0;
    background: transparent;
    color: var(--c-muted);
    cursor: pointer;
  }
  .body {
    overflow-wrap: anywhere;
  }
  .emoji {
    font-size: var(--chat-emoji);
  }
  .greeting {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s1);
    width: 100%;
    height: var(--control-sm);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-pill);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
    cursor: pointer;
  }
  .greeting:disabled {
    cursor: default;
  }
  .greeting.sent {
    color: var(--c-muted);
    font-weight: var(--fw-text);
  }
  .greeting .emoji {
    font-size: var(--fs-count);
  }
  .stamps {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: var(--s1);
  }
  .stamps button {
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    width: min(100%, var(--control));
    justify-self: center;
    padding: 0;
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-pill);
    background: var(--c-surface);
    font-size: var(--chat-emoji);
    cursor: pointer;
  }
  .stamps button:disabled {
    opacity: var(--eliminated-opacity);
    cursor: default;
  }
  form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--s1);
  }
  input {
    min-width: 0;
    height: var(--control-sm);
    padding-inline: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), 1em);
  }
  .remaining {
    grid-column: 1 / -1;
    text-align: end;
  }
  .notice,
  .remaining {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .error {
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
</style>
