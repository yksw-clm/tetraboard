<script lang="ts" module>
  /**
   * 画像が読めなかったときに呼ぶ。サーバーで描いた画像は、画面が動き出す前に読み終えていることがあるので、
   * 付けた時点で読めていなければすぐ呼ぶ。属性の onerror は、サーバーで描くとインラインの属性になり CSP に止められる。
   */
  export function onImageError(failed: () => void) {
    return (node: HTMLImageElement) => {
      // 画面で描いた画像は、付けた時点で src がまだ入っていない（読み込み前で complete になる）。
      if (node.getAttribute("src") && node.complete && node.naturalWidth === 0) failed();
      node.addEventListener("error", failed);
      return () => node.removeEventListener("error", failed);
    };
  }
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import Crown from "./Crown.svelte";
  let {
    kind = "human",
    host = false,
    children,
    connection,
    image,
    fallback,
  }: {
    kind?: "human" | "cpu" | "empty";
    host?: boolean;
    children?: Snippet;
    image?: string;
    fallback?: string;
    connection?: "online" | "offline";
  } = $props();

  let failedImage = $state<string>();
  let failedFallback = $state<string>();
  let source = $derived(
    image === failedImage ? (fallback === failedFallback ? undefined : fallback) : image,
  );

  $effect.pre(() => {
    if (image) failedImage = undefined;
    if (fallback) failedFallback = undefined;
  });
</script>

<span class="avatar" class:cpu={kind === "cpu"} class:empty={kind === "empty"}>
  {#if kind === "human" && source}
    {#key source}
      {@const src = source}
      <img
        {src}
        alt=""
        {@attach onImageError(() => {
          // 書き換えると src も変わるので、先に控える。
          const failed = src;
          if (failed === image) failedImage = failed;
          if (failed === fallback) failedFallback = failed;
        })}
      />
    {/key}
  {:else}
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {#if kind === "cpu"}
        <rect x="6" y="8" width="12" height="9" rx="2.5" fill="currentColor" />
        <circle class="eye" cx="9.6" cy="12.4" r="1.4" /><circle
          class="eye"
          cx="14.4"
          cy="12.4"
          r="1.4"
        />
        <path
          d="M12 8V5.5"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
        /><circle cx="12" cy="5" r="1.3" fill="currentColor" />
      {:else}
        <circle cx="12" cy="9.5" r="4.1" fill="currentColor" /><path
          d="M3.6 24v-2a8.4 6.2 0 0 1 16.8 0v2Z"
          fill="currentColor"
        />
      {/if}
    </svg>
  {/if}
  {#if host}<span class="crown"><Crown /></span>{/if}
  {@render children?.()}
  {#if connection && kind === "human"}<span
      class="presence {connection}"
      role="img"
      aria-label={connection === "online" ? "接続中" : "切断中"}
    ></span>{/if}
</span>

<style>
  .avatar {
    position: relative;
    display: inline-grid;
    flex: none;
    width: var(--avatar-size);
    height: var(--avatar-size);
    color: var(--c-surface);
  }
  .crown {
    position: absolute;
    display: flex;
    inset: 0 auto auto 50%;
    transform: translate(-50%, -50%);
    pointer-events: none;
  }
  .avatar > img,
  .avatar > svg {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: var(--c-avatar);
  }
  .cpu > svg {
    background: var(--c-cpu);
  }
  .empty > svg {
    background: var(--c-empty);
  }
  .presence {
    position: absolute;
    right: 0;
    bottom: 0;
    width: max(10px, calc(var(--avatar-size) * 0.3));
    height: max(10px, calc(var(--avatar-size) * 0.3));
    border: 2px solid var(--card-bg, var(--c-surface));
    border-radius: 50%;
    transform: translate(30%, 6%);
  }
  .online {
    background: var(--c-presence-online);
  }
  .offline {
    background: var(--c-presence-offline);
  }
  .eye {
    fill: var(--c-cpu);
  }
</style>
