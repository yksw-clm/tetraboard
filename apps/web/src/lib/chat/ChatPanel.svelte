<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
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
  import { ROOM_CLOSED_TEXT } from "#lib/room/presentation.ts";
  import { chatStampOrder, chatStamps } from "./stamps.ts";

  let {
    messages,
    players,
    playerId,
    ready,
    closed = false,
    seated,
    chatError = "",
    cooldown = false,
    chat,
    stamp,
    report,
  }: {
    messages: readonly ChatMessage[];
    players?: ReadonlyMap<string, PlayerProfile>;
    playerId?: string;
    ready: boolean;
    /** ルームが閉じたか。閉じたら、つなぎ直しを待つ文の代わりに閉じたことを出す。 */
    closed?: boolean;
    seated: boolean;
    chatError?: string;
    cooldown?: boolean;
    chat?: (text: string) => boolean | Promise<boolean>;
    stamp?: (id: ChatStampId) => boolean | Promise<boolean>;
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
    {#each messages as message (message.id)}
      {@const { name, avatar, premium } = playerProfile(message.playerId, players)}
      <li class="message" class:own={message.playerId === playerId}>
        <div class="byline">
          <Avatar {premium} {...avatarImage(avatar)} />
          <strong><FitText text={name} /><PremiumNameSuffix {premium} /></strong>
          <time datetime={new Date(message.sentAt).toISOString()}>
            {clock.format(message.sentAt)}
          </time>
          {#if message.playerId !== playerId}
            <button
              class="report"
              type="button"
              aria-label={name + "の発言を通報"}
              onclick={() => report(message)}
            >
              …
            </button>
          {/if}
        </div>
        <p class="body">
          {#if message.kind === "stamp"}
            <span class="emoji">{chatStamps[message.stamp].emoji}</span>
            {chatStamps[message.stamp].label}
          {:else}
            {message.text}
          {/if}
        </p>
      </li>
    {/each}
  </ol>
  {#if ready && seated}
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
      {closed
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
    --card-bg: var(--c-row);
    margin-block-end: var(--s1);
    padding: var(--s2);
    border-radius: var(--r-button);
    background: var(--c-row);
  }
  .own {
    --card-bg: var(--c-own);
    background: var(--c-own);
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
  .byline :global(.avatar) {
    margin: var(--avatar-ring-out);
  }
  time {
    flex: none;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .report {
    min-width: var(--chat-report-size);
    min-height: var(--chat-report-size);
    margin-inline-start: auto;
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
