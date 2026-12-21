<script lang="ts">
  import { avatarUrl } from "#lib/profile/avatars.ts";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import Menu from "@tetraboard/ui/Menu";
  import FitText from "@tetraboard/ui/FitText";
  import type { RoomCommand } from "./connection";
  import { chairName, cpuLabel, type Chair, type CpuOption } from "./presentation";
  let {
    roomName,
    chairs,
    note,
    options,
    host,
    seated,
    ready,
    join,
    send,
  }: {
    roomName: string;
    chairs: readonly Chair[];
    note: string;
    options: readonly CpuOption[];
    host: boolean;
    seated: boolean;
    ready: boolean;
    join: (seat: number) => void;
    send: (command: RoomCommand) => void;
  } = $props();
  let copied = $state(false);
  let copyError = $state(false);
  const filled = $derived(chairs.filter((chair) => chair.kind !== "empty").length);
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      copied = true;
      copyError = false;
    } catch {
      copyError = true;
    }
  }
</script>

<section class="panel" class:two-seats={chairs.length === 2} aria-label="対局前の席">
  <h2>
    <div class="room-name"><FitText text={roomName} minimum={0} /></div>
    <span>
      {filled}/{chairs.length}人
    </span>
  </h2>
  <p class="note">{note}</p>
  {#each chairs as chair, seat (seat)}
    <div class="row" class:mine={chair.kind === "self"}>
      <span class="number">席{seat + 1}</span>
      <Avatar
        image={chair?.kind === "self" || chair?.kind === "other"
          ? avatarUrl(chair.avatar)
          : undefined}
        host={(chair.kind === "self" || chair.kind === "other") && chair.host}
        kind={chair.kind === "cpu" ? "cpu" : chair.kind === "empty" ? "empty" : "human"}
      />
      <div class="name">
        <FitText text={chairName(chair)} />
        {#if chair.kind === "cpu"}<span class="level">{cpuLabel(options, chair.level)}</span>{/if}
      </div>
      {#if chair.kind === "empty"}
        {#if !seated}<Button size="small" disabled={!ready} onclick={() => join(seat)}>
            この席に座る
          </Button>{/if}
        {#if host && options.length}
          <Menu
            origin="bottom right"
            label="CPU の強さ"
            panelStyle="right: 0; bottom: 100%; width: var(--cpu-menu);"
            disabled={!ready}
          >
            {#snippet trigger(attributes)}
              <Button size="small" disabled={!ready} {...attributes}>CPU を入れる</Button>
            {/snippet}
            {#snippet children(close)}
              <div class="menu-items">
                <span>CPU の強さ</span>
                {#each options as option, index (index)}
                  <button
                    type="button"
                    onclick={() => {
                      close();
                      send({ type: "addCpu", seat, level: option.level });
                    }}
                  >
                    {option.label}<small>Lv{index + 1}</small>
                  </button>
                {/each}
              </div>
            {/snippet}
          </Menu>
        {/if}
      {:else if chair.kind === "cpu"}
        {#if host}<Button
            size="small"
            disabled={!ready}
            onclick={() => send({ type: "removeCpu", seat })}
          >
            外す
          </Button>{/if}
      {:else}<span class="tag">着席</span>{/if}
    </div>
  {/each}
  <div class="actions">
    <Button onclick={copy}>{copied ? "URL をコピーしました" : "友達を呼ぶ（URL をコピー）"}</Button>
  </div>
  {#if copyError}<p role="alert">URL をコピーできませんでした。</p>{/if}
</section>

<style>
  .panel {
    --c-wait: rgb(255 255 255 / 96%);
    --wait-row: 46px;
    --row-avatar: 30px;
    --seat-label: 30px;
    --wait-row-min: 36px;
    --cpu-menu: 176px;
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
  .two-seats .actions {
    margin-top: var(--s3);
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
  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--s2);
    flex: 0 1 var(--wait-row);
    min-height: var(--wait-row-min);
    border-bottom: var(--bw) solid var(--c-border);
  }
  .mine {
    margin-inline: calc(-1 * var(--s2));
    padding-inline: var(--s2);
    background: var(--c-own);
    border-radius: var(--r-chip);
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
  .tag,
  .level {
    white-space: nowrap;
    padding: var(--s1) var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-size: var(--fs-small);
    font-weight: var(--fw-ui);
  }
  .level {
    background: var(--c-row);
    color: var(--c-direction);
  }
  .actions {
    margin-top: auto;
    display: grid;
  }
  @media (max-width: 1023px) {
    .panel:not(.two-seats) .actions {
      padding-top: var(--s2);
    }
  }
  /*
   * スマホの四人用の板は盤の高さまで低くなる（ADR 0057 の決定 3）。低いときは余白と行と
   * ボタンを詰め、説明を 1 行にする。さらに低いときは説明を出さない（色や方角は始めるときに決まる）。
   */
  @container (max-height: 299px) {
    .panel {
      padding: var(--s3);
      --wait-row-min: var(--control-sm);
    }
    .note {
      margin: 2px 0 6px;
      font-size: var(--fs-small);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .actions {
      --control: var(--control-sm);
    }
  }
  @container (max-height: 259px) {
    .note {
      display: none;
    }
  }
  .menu-items {
    display: grid;
  }
  .menu-items > span {
    padding: var(--s1) var(--s2);
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  .menu-items button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: transparent;
    border: 0;
    height: var(--control);
    padding-inline: var(--s2);
    border-radius: var(--r-button);
    cursor: pointer;
    font-weight: var(--fw-ui);
    transition:
      background-color var(--dur-fast) var(--ease-enter),
      transform var(--dur-fast) var(--ease-enter);
  }
  @media (hover: hover) and (pointer: fine) {
    .menu-items button:hover {
      background: var(--c-accent-soft);
    }
  }
  .menu-items button:focus-visible {
    background: var(--c-accent-soft);
  }
  .menu-items button:active {
    background: var(--c-accent-soft-pressed);
    transform: scale(var(--press-scale));
  }
  .menu-items small {
    color: var(--c-muted);
  }
</style>
