<script lang="ts">
  import type { Snippet } from "svelte";
  import GreenBand from "@tetraboard/ui/GreenBand";

  let {
    cover,
    preview,
    topActions = false,
    avatar,
    details,
    actions,
  }: {
    cover: string | null;
    preview?: string;
    topActions?: boolean;
    avatar: Snippet;
    details: Snippet;
    actions?: Snippet;
  } = $props();

  const src = $derived(
    preview ?? (cover ? `/api/images/covers/${encodeURIComponent(cover)}` : null),
  );
  let loaded = $state(false);

  function showImage() {
    loaded = true;
  }

  function hideImage() {
    loaded = false;
  }

  function watchImage(node: HTMLImageElement) {
    // SSR では hydration より先に読めることがある。CSP に合わせて聞き手は属性にしない。
    if (node.complete && node.naturalWidth > 0) showImage();
    node.addEventListener("load", showImage);
    node.addEventListener("error", hideImage);
    return () => {
      node.removeEventListener("load", showImage);
      node.removeEventListener("error", hideImage);
      hideImage();
    };
  }
</script>

{#snippet profile()}
  <div class="profile">
    {@render avatar()}
    <div class="details">{@render details()}</div>
  </div>
{/snippet}

{#if src}
  <!-- 読む前と読めなかったときも同じ高さと並びで緑の地にし、画像だけを後から出す。中身をずらさない。 -->
  <div class="cover-wrap">
    <div class="cover" data-loaded={loaded || undefined}>
      {#key src}
        <img
          {src}
          width="1500"
          height="500"
          alt=""
          decoding="async"
          fetchpriority="high"
          {@attach watchImage}
        />
        <img
          class="blurred"
          {src}
          width="1500"
          height="500"
          alt=""
          aria-hidden="true"
          decoding="async"
        />
      {/key}
      <div class="scrim" aria-hidden="true"></div>
      <div class="top">
        {#if actions}<div class="actions">{@render actions()}</div>{/if}
      </div>
      <div class="body">{@render profile()}</div>
    </div>
  </div>
{:else}
  <GreenBand compact>
    {#if topActions && actions}
      <div class="actions green-top">{@render actions()}</div>
    {/if}
    <div class="profile">
      {@render avatar()}
      <div class="details">
        {@render details()}
        {#if actions && !topActions}<div class="actions green">{@render actions()}</div>{/if}
      </div>
    </div>
  </GreenBand>
{/if}

<style>
  .profile {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .details {
    grid-template-columns: minmax(0, 1fr);
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .actions {
    position: relative;
    --menu-offset: var(--s1);
    /* メニューを最後のボタンの下にそろえるため、幅はボタンの分だけにする。 */
    width: fit-content;
    max-width: 100%;
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .actions.green {
    margin-top: var(--s2);
  }
  .green-top {
    justify-content: flex-end;
    margin: calc(-1 * var(--s2)) 0 var(--s2);
  }
  .cover-wrap {
    container-type: inline-size;
  }
  .cover {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: clamp(196px, 50cqw, 300px);
    overflow: clip;
    background: var(--c-lobby-green-dark);
    color: var(--c-surface);
    --focus-color: var(--c-surface);
  }
  .top,
  .body {
    position: relative;
    width: 100%;
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding-inline: var(--s4);
    box-sizing: border-box;
  }
  .top {
    display: flex;
    justify-content: flex-end;
    padding-top: var(--s3);
    z-index: 1;
  }
  .top .actions {
    --c-lobby-panel: rgb(0 0 0 / 78%);
    --c-lobby-button-border: rgb(255 255 255 / 90%);
  }
  .top .actions :global(:is(a, button):not([role="menuitem"])) {
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    box-shadow: 0 1px 6px rgb(0 0 0 / 35%);
    position: relative;
  }
  /* 見た目は 36px、押せる所は上下に 4px ずつ足して 44px。 */
  .top .actions :global(:is(a, button):not([role="menuitem"]))::after {
    content: "";
    position: absolute;
    inset: -4px 0;
  }
  img,
  .scrim {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0;
  }
  .cover[data-loaded] :is(img, .scrim) {
    opacity: 1;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .blurred {
    filter: blur(1px);
    mask-image: linear-gradient(to bottom, transparent 38%, #000 85%);
  }
  .scrim {
    background: linear-gradient(to bottom, transparent 38%, rgb(0 0 0 / 17%) 65%, rgb(0 0 0 / 34%));
  }
  .body {
    padding-block: var(--s4);
  }
  .body .details {
    text-shadow:
      0 0 1px rgb(0 0 0 / 90%),
      0 1px 2px rgb(0 0 0 / 80%),
      0 0 10px rgb(0 0 0 / 55%);
    --c-mypage-profile-note: #fff;
    color: #fff;
  }
  /* カバーの上では、名前、@ID、日付をどれも白にそろえる。 */
  .body .details :global(:is(h1, p)) {
    color: #fff;
  }
  .body .details :global(h1) {
    position: relative;
    isolation: isolate;
    display: flex;
    justify-self: start;
    width: fit-content;
    max-width: 100%;
  }
  .body .details :global(h1)::before {
    content: "";
    position: absolute;
    inset: -24px -24px -32px;
    z-index: -1;
    background: radial-gradient(closest-side, rgb(0 0 0 / 30%), transparent);
    pointer-events: none;
  }
  .body .profile :global(.avatar-frame) {
    box-shadow: 0 0 0 2px rgb(255 255 255 / 85%);
  }
</style>
