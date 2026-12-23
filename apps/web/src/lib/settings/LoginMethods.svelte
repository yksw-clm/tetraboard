<script module lang="ts">
  export type LoginMethodMessage = {
    text: string;
    tone: "ok" | "error";
    link?: { href: string; text: string };
  };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { providerLabels, type ProviderId } from "#lib/auth.ts";
  import ProviderLogo from "#lib/shell/ProviderLogo.svelte";

  let {
    linked,
    action,
    messages,
  }: {
    linked: ProviderId[];
    messages?: Partial<Record<ProviderId, LoginMethodMessage>>;
    action?: Snippet<[{ provider: ProviderId; linked: boolean; last: boolean }]>;
  } = $props();

  const providers: ProviderId[] = ["google", "discord", "x"];
</script>

<ul role="list">
  {#each providers as provider (provider)}
    {@const connected = linked.includes(provider)}
    {@const message = messages?.[provider]}
    <li>
      <div class="method">
        <span class="logo"><ProviderLogo {provider} /></span>
        <span class="name">
          <strong>{providerLabels[provider]}</strong>
          <small class:connected>{connected ? "つながっています" : "つながっていません"}</small>
        </span>
        {@render action?.({ provider, linked: connected, last: connected && linked.length === 1 })}
      </div>
      {#if message}
        <p
          class="message"
          class:success={message.tone === "ok"}
          role={message.tone === "ok" ? "status" : "alert"}
        >
          {message.text}
          {#if message.link}
            <a href={message.link.href}>{message.link.text}</a>
          {/if}
        </p>
      {/if}
    </li>
  {/each}
</ul>
{#if linked.length === 1}
  <p>最後のログイン方法は外せません。</p>
{:else if linked.length > 1}
  <p>どれでも同じアカウントにログインできます。</p>
{/if}

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: var(--s1) var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  .method {
    display: flex;
    align-items: center;
    gap: var(--s3);
    min-height: var(--control-lg);
  }
  li {
    padding-block: var(--s2);
  }
  .message {
    color: var(--c-danger);
    margin: 0 0 var(--s2);
  }
  .message.success {
    color: var(--c-accent-text);
  }
  .message a {
    color: inherit;
  }
  li + li {
    border-top: var(--bw) solid var(--c-border);
  }
  .logo {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--control-sm);
    height: var(--control-sm);
    border-radius: 50%;
    background: var(--c-row);
    --provider-logo-size: var(--s5);
  }
  .name {
    display: grid;
    flex: 1;
    min-width: 0;
    font-size: var(--fs-body);
  }
  small,
  p {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .connected {
    color: var(--c-accent-text);
  }
  p {
    margin: var(--s3) 0 0;
  }
</style>
