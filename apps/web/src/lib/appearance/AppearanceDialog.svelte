<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import LazyBody from "#lib/sheet/LazyBody.svelte";
  import { appearancePicker } from "./lazy.ts";
  import { appearanceFamilyInfo, type AppearanceFamily } from "./catalog";
  import type { CurrentAppearance } from "./current.svelte";

  let {
    current,
    family,
    close,
    load = appearancePicker.load,
  }: {
    current: CurrentAppearance;
    family: AppearanceFamily;
    close: () => void;
    load?: typeof appearancePicker.load;
  } = $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const label = $derived(appearanceFamilyInfo[family].title);
</script>

{#snippet contents()}
  <div class="content">
    <header>
      <h2>{label}</h2>
      <Button variant="ghost" size="icon" aria-label="閉じる" onclick={close}>×</Button>
    </header>
    <LazyBody {load} failure="見た目の一覧を読み込めませんでした。">
      {#snippet children(AppearancePicker)}
        <AppearancePicker {current} families={[family]} compact />
      {/snippet}
    </LazyBody>
  </div>
{/snippet}

<div class="appearance-overlay">
  {#if desktop.current}
    <Dialog {label} {close} placement="right">
      {@render contents()}
    </Dialog>
  {:else}
    <Sheet {label} {close}>
      {@render contents()}
    </Sheet>
  {/if}
</div>

<style>
  .appearance-overlay {
    /* 選びながら盤の色を見比べられるよう、後ろを暗くしない。外を押すと閉じるのは今のまま。 */
    --c-scrim: transparent;
    --app-drawer-width: 360px;
    --dialog-width: 480px;
  }
  .content {
    padding: var(--s4);
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--s2);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-note);
  }
  @media (max-width: 1023px) {
    .appearance-overlay :global(dialog) {
      max-height: 50dvh;
      padding: 0;
    }
    .content {
      --lazy-body-min-block-size: calc(var(--s8) * 5 + var(--s4));
      max-width: 480px;
      margin-inline: auto;
      padding-block: var(--s2) max(var(--s3), env(safe-area-inset-bottom));
    }
  }
</style>
