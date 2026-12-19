<script lang="ts">
  import Tabs from "@tetraboard/ui/Tabs";
</script>

{#snippet preparing(name: string)}
  <p class="preparing">{name}は準備中です</p>
{/snippet}
<aside>
  <Tabs
    label="ルームの情報"
    tabs={[
      { label: "チャット", panel: chatPanel },
      { label: "棋譜", panel: recordPanel },
      { label: "ルーム", panel: roomPanel },
    ]}
  />
</aside>
{#snippet chatPanel()}{@render preparing("チャット")}{/snippet}
{#snippet recordPanel()}{@render preparing("棋譜")}{/snippet}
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
