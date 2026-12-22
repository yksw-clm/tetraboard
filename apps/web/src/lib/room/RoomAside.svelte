<script lang="ts">
  import type { Snippet } from "svelte";
  import Tabs from "@tetraboard/ui/Tabs";
  let {
    chatPanel,
    record,
    afterRecord,
    hideChat = false,
    hideRoom = false,
    inert = false,
    selected = $bindable(0),
  }: {
    chatPanel?: Snippet;
    record?: Snippet;
    afterRecord?: { label: string; panel: Snippet };
    hideChat?: boolean;
    hideRoom?: boolean;
    inert?: boolean;
    selected?: number;
  } = $props();
</script>

{#snippet preparing(name: string)}
  <p class="preparing">{name}は準備中です</p>
{/snippet}
<aside {inert}>
  <Tabs
    label="ルームの情報"
    bind:selected
    tabs={[
      ...(hideChat ? [] : [{ label: "チャット", panel: chatPanel ?? emptyChat }]),
      { label: "棋譜", panel: record ?? emptyRecord },
      ...(afterRecord ? [afterRecord] : []),
      ...(hideRoom ? [] : [{ label: "ルーム", panel: roomPanel }]),
    ]}
  />
</aside>
{#snippet emptyChat()}{@render preparing("チャット")}{/snippet}
{#snippet emptyRecord()}{@render preparing("棋譜")}{/snippet}
{#snippet roomPanel()}{@render preparing("ルームの情報")}{/snippet}

<style>
  aside {
    display: none;
  }
  .preparing {
    margin: 0;
    padding: var(--s4);
    font-size: var(--fs-note);
    color: var(--c-muted);
  }
  @media (min-width: 1024px) {
    aside {
      display: block;
      position: fixed;
      right: 0;
      top: var(--top-height);
      bottom: 0;
      width: var(--side-width);
      background: var(--c-surface);
      border-left: var(--bw) solid var(--c-border);
    }
  }
</style>
