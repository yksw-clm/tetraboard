<!--
  枠が出ることがある場所では premium と一緒に ringSpace を渡す。
  ringSpace は契約の有無にかかわらず枠の幅を外側の余白に取り、並びをそろえる。
  枠はアイコンのふちに隙間なく付け、端数の画素で線が抜けないよう、絵のふちの下へわずかに重ねる。
-->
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
  import { premiumRing } from "./premium-ring";
  import Crown from "./Crown.svelte";
  import Trophy from "./Trophy.svelte";
  let {
    kind = "human",
    host = false,
    champion = false,
    children,
    connection,
    image,
    fallback,
    premium = false,
    ringSpace = false,
    calm = false,
  }: {
    kind?: "human" | "cpu" | "empty";
    host?: boolean;
    /** そのゲームの「前回優勝」。左上に小さなトロフィーを付ける（ADR 0215）。 */
    champion?: boolean;
    premium?: boolean;
    ringSpace?: boolean;
    calm?: boolean;
    children?: Snippet;
    image?: string;
    fallback?: string;
    connection?: "online" | "offline";
  } = $props();

  const showRing = $derived(premium && kind === "human");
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

<span
  class="avatar"
  class:cpu={kind === "cpu"}
  class:empty={kind === "empty"}
  class:premium={showRing}
  class:ring-space={ringSpace}
>
  {#if showRing}
    <span class="ring-effects" aria-hidden="true" {@attach premiumRing(calm)}>
      <span class="ring" aria-hidden="true"></span>
      <span class="fx" aria-hidden="true"><i></i></span>
      <span class="spark" aria-hidden="true"></span>
    </span>
  {/if}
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
  {#if champion && kind === "human"}<span class="champion" role="img" aria-label="前回優勝">
      <Trophy />
    </span>{/if}
  {@render children?.()}
  {#if connection && kind === "human"}<span
      class="presence {connection}"
      role="img"
      aria-label={connection === "online" ? "接続中" : "切断中"}
    ></span>{/if}
</span>

<style>
  .avatar {
    --ring-width: var(--avatar-ring-w, max(2px, calc(var(--avatar-size) * 0.07)));
    --ring-overlap: 0.5px;
    isolation: isolate;
    position: relative;
    display: inline-grid;
    flex: none;
    width: var(--avatar-size);
    height: var(--avatar-size);
    color: var(--c-surface);
  }
  .crown,
  .presence,
  .champion {
    z-index: 2;
  }
  /*
   * 左上に置く。下の中央は席の印（SeatBadge、石の色・方角）、右下は接続の点、右上は Premium の星、
   * 上の中央はホストの王冠が使うので、空いている角に置き、王冠とも重ならない大きさにとどめる。
   */
  .champion {
    position: absolute;
    left: 0;
    top: 0;
    display: grid;
    place-items: center;
    width: max(14px, calc(var(--avatar-size) * 0.34));
    height: max(14px, calc(var(--avatar-size) * 0.34));
    border-radius: 50%;
    background: var(--card-bg, var(--c-surface));
    box-shadow: 0 0 0 1.5px var(--c-crown);
    transform: translate(-30%, -6%);
    pointer-events: none;
    --trophy-size: 72%;
  }
  .ring-space {
    margin: var(--ring-width);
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

  .ring-effects,
  .ring-effects::before,
  .ring,
  .fx,
  .fx > i,
  .spark {
    position: absolute;
    pointer-events: none;
  }
  .ring-effects {
    inset: 0;
  }
  .ring-effects::before,
  .ring,
  .fx {
    inset: calc(-1 * var(--ring-width));
    border-radius: 50%;
  }
  .ring-effects::before {
    content: "";
    z-index: -2;
    box-shadow: var(--shadow-premium-ring);
  }
  .ring,
  .fx {
    /* 金の帯は絵のふちより --ring-overlap だけ内から始め、絵の下に隠す。 */
    --ring-inner: calc(100% - var(--ring-width) - var(--ring-overlap));
    --ring-edge: calc(100% - var(--ring-width));
    --ring-mask: radial-gradient(
      closest-side,
      transparent calc(var(--ring-inner) - 0.5px),
      #000 var(--ring-inner)
    );
    -webkit-mask: var(--ring-mask);
    mask: var(--ring-mask);
  }
  .ring {
    z-index: -2;
    background:
      radial-gradient(
        closest-side,
        var(--c-premium-ring-edge) var(--ring-edge),
        transparent calc(var(--ring-edge) + 0.8px)
      ),
      var(--c-premium-ring);
  }
  .fx {
    z-index: -1;
    overflow: hidden;
  }
  .fx > i {
    inset: 0 -100%;
    background: var(--c-premium-glint);
    transform: translateX(-34%);
  }
  .spark {
    --spark-size: max(8px, calc(var(--avatar-size) * 0.28));
    /* 45° の位置で金の帯の中央に合わせる。 */
    --spark-offset: calc(14.645% - var(--ring-width) / 2 * 0.7071 - var(--spark-size) / 2);
    z-index: 1;
    top: var(--spark-offset);
    right: var(--spark-offset);
    width: var(--spark-size);
    height: var(--spark-size);
    opacity: 0;
    filter: drop-shadow(0 0 1px var(--c-premium-spark-glow));
  }
  .spark::before {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--c-premium-spark);
    clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%);
  }
  /*
   * 盤のある画面では、光と星を描かず、止まった金だけにする（ADR 0161）。
   * 動きだけを止めず要素ごと外し、transform、filter、mask の合成のもとを残さない。
   */
  :global(:root[data-ring-still]) .fx,
  :global(:root[data-ring-still]) .spark {
    display: none;
  }
  .ring-effects:global([data-ring-live]) .fx > i {
    animation: glint 6s ease-in-out infinite;
  }
  .ring-effects:global([data-ring-live]) .spark {
    animation: spark 6s ease-out infinite;
  }
  .ring-effects:global([data-ring-live][data-ring-calm]) .fx > i {
    animation-name: glint-calm;
    animation-duration: 30s;
  }
  .ring-effects:global([data-ring-live][data-ring-calm]) .spark {
    animation-name: spark-calm;
    animation-duration: 30s;
  }
  @keyframes glint {
    from {
      transform: translateX(-34%);
    }
    12%,
    to {
      transform: translateX(34%);
    }
  }
  @keyframes glint-calm {
    from {
      transform: translateX(-34%);
    }
    2.4%,
    to {
      transform: translateX(34%);
    }
  }
  @keyframes spark {
    from,
    7% {
      opacity: 0;
      transform: scale(0.2);
    }
    10% {
      opacity: 1;
      transform: scale(1) rotate(20deg);
    }
    15%,
    to {
      opacity: 0;
      transform: scale(0.3) rotate(40deg);
    }
  }
  @keyframes spark-calm {
    from,
    1.4% {
      opacity: 0;
      transform: scale(0.2);
    }
    2% {
      opacity: 1;
      transform: scale(1) rotate(20deg);
    }
    3%,
    to {
      opacity: 0;
      transform: scale(0.3) rotate(40deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fx,
    .spark {
      display: none;
    }
  }
</style>
