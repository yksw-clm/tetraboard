<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { avatarSize } from "#lib/profile/avatars.ts";
  import { encodeAvatar, type CropResult } from "#lib/profile/image-bytes.ts";
  import ProfileEditorBar from "./ProfileEditorBar.svelte";

  let {
    bitmap,
    back,
    done,
  }: {
    bitmap: ImageBitmap;
    back: () => void;
    done: (result: Exclude<CropResult, string>, source: ImageBitmap) => void;
  } = $props();

  const description = $props.id();
  const title = "画像の切り抜き";
  let stage: HTMLDivElement;
  let width = $state(0);
  let display = $state<HTMLCanvasElement>();
  let card = $state<HTMLCanvasElement>();
  let chat = $state<HTMLCanvasElement>();
  let zoom = $state(1);
  let x = $state(0.5);
  let y = $state(0.5);
  let busy = $state(false);
  let error = $state("");
  const shortest = $derived(Math.min(bitmap.width, bitmap.height));
  const pointers = new Map<number, PointerEvent>();

  function clampCenter(value: number, length: number, scale: number) {
    const half = shortest / (length * scale * 2);
    return Math.max(half, Math.min(1 - half, value));
  }

  function move(dx: number, dy: number, scale = zoom, anchorX = 0, anchorY = 0) {
    const next = Math.max(1, Math.min(4, scale));
    const anchorShift = shortest * (1 / zoom - 1 / next);
    x = clampCenter(
      x + (anchorShift * anchorX - (dx * shortest) / next) / bitmap.width,
      bitmap.width,
      next,
    );
    y = clampCenter(
      y + (anchorShift * anchorY - (dy * shortest) / next) / bitmap.height,
      bitmap.height,
      next,
    );
    zoom = next;
  }

  function draw(canvas: HTMLCanvasElement) {
    const size = shortest / zoom;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      bitmap,
      x * bitmap.width - size / 2,
      y * bitmap.height - size / 2,
      size,
      size,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  }

  $effect(() => {
    for (const canvas of [display, card, chat]) if (canvas) draw(canvas);
  });

  function pointerDown(event: PointerEvent) {
    if (event.button !== 0 || pointers.size >= 2) return;
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, event);
  }

  function pointerMove(event: PointerEvent) {
    const prev = pointers.get(event.pointerId);
    if (!prev || !width) return;
    const other = [...pointers.values()].find((p) => p.pointerId !== event.pointerId);
    pointers.set(event.pointerId, event);
    const dx = (event.clientX - prev.clientX) / width;
    const dy = (event.clientY - prev.clientY) / width;
    if (!other) {
      move(dx, dy);
      return;
    }
    const previousDistance = Math.hypot(prev.clientX - other.clientX, prev.clientY - other.clientY);
    const distance = Math.hypot(event.clientX - other.clientX, event.clientY - other.clientY);
    const rect = stage.getBoundingClientRect();
    const anchorX = ((prev.clientX + other.clientX) / 2 - rect.left) / width - 0.5;
    const anchorY = ((prev.clientY + other.clientY) / 2 - rect.top) / width - 0.5;
    move(
      dx / 2,
      dy / 2,
      previousDistance ? (zoom * distance) / previousDistance : zoom,
      anchorX,
      anchorY,
    );
  }

  function pointerEnd(event: PointerEvent) {
    pointers.delete(event.pointerId);
  }

  $effect(() => {
    function wheel(event: WheelEvent) {
      if (!width) return;
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1);
      move(
        0,
        0,
        zoom * Math.exp(-delta / 400),
        (event.clientX - rect.left) / width - 0.5,
        (event.clientY - rect.top) / width - 0.5,
      );
    }
    stage.addEventListener("wheel", wheel, { passive: false });
    return () => stage.removeEventListener("wheel", wheel);
  });

  function keys(event: KeyboardEvent) {
    if (!width) return;
    const step = (event.shiftKey ? 16 : 4) / width;
    switch (event.key) {
      case "ArrowLeft":
        move(step, 0);
        break;
      case "ArrowRight":
        move(-step, 0);
        break;
      case "ArrowUp":
        move(0, step);
        break;
      case "ArrowDown":
        move(0, -step);
        break;
      case "+":
      case "=":
        move(0, 0, zoom + 0.1);
        break;
      case "-":
        move(0, 0, zoom - 0.1);
        break;
      case "0":
        x = y = 0.5;
        zoom = 1;
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  async function finish() {
    const source = bitmap;
    busy = true;
    error = "";
    try {
      const canvas = document.createElement("canvas");
      canvas.width = avatarSize.width;
      canvas.height = avatarSize.height;
      draw(canvas);
      const result = await encodeAvatar(canvas);
      if (typeof result !== "string") {
        done(result, source);
        return;
      }
      error = result === "too_large" ? "画像が大きすぎます。" : "この画像は使えません。";
    } catch {
      error = "この画像は使えません。";
    } finally {
      busy = false;
    }
  }
</script>

<ProfileEditorBar {title} back dismiss={back} {busy}>
  <Button size="small" variant="primary" disabled={busy} onclick={finish}>決める</Button>
</ProfileEditorBar>
<div class="crop">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (切り抜きの枠をポインターとキーで操作する) -->
  <div
    class="stage"
    role="group"
    aria-label="切り抜く範囲"
    aria-describedby={description}
    tabindex="0"
    bind:this={stage}
    bind:clientWidth={width}
    onpointerdown={pointerDown}
    onpointermove={pointerMove}
    onlostpointercapture={pointerEnd}
    onkeydown={keys}
  >
    <canvas bind:this={display} width="640" height="640"></canvas>
    <div class="mask" aria-hidden="true"></div>
  </div>
  <div class="zoom">
    <Button
      size="icon"
      variant="ghost"
      aria-label="小さくする"
      onclick={() => move(0, 0, zoom - 0.25)}
    >
      －
    </Button>
    <input
      type="range"
      min="1"
      max="4"
      step="0.01"
      value={zoom}
      oninput={(event) => move(0, 0, event.currentTarget.valueAsNumber)}
      aria-label="大きさ"
    />
    <Button
      size="icon"
      variant="ghost"
      aria-label="大きくする"
      onclick={() => move(0, 0, zoom + 0.25)}
    >
      ＋
    </Button>
  </div>
  <p class="hint">ドラッグで動かし、2 本の指かつまみで大きさを合わせます</p>
  <p class="sr" id={description}>
    矢印キーで動かし、Shift と矢印で大きく動かします。＋と－で大きさを変え、0 で元に戻します。
  </p>
  <p class="sr" aria-live="polite">大きさ {Math.round(zoom * 100)}%</p>
  <div class="preview">
    <canvas bind:this={card} width="50" height="50"></canvas>
    <canvas bind:this={chat} width="24" height="24"></canvas>
    <span>札とチャットでの見え方</span>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .crop {
    display: grid;
    gap: var(--s3);
    padding-block: var(--s4) var(--s2);
  }
  .stage {
    position: relative;
    width: min(100%, 320px, 38dvh);
    aspect-ratio: 1;
    margin-inline: auto;
    overflow: hidden;
    border-radius: var(--r-panel);
    background: var(--c-avatar);
    touch-action: none;
    cursor: grab;
  }
  .stage:active {
    cursor: grabbing;
  }
  .stage:focus-visible {
    outline: var(--bw-strong) solid var(--focus-color);
    outline-offset: 2px;
  }
  .stage canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .mask {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    box-shadow: 0 0 0 999px rgb(0 0 0 / 55%);
    border: var(--bw-strong) solid rgb(255 255 255 / 90%);
    pointer-events: none;
  }
  .zoom {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr) 40px;
    align-items: center;
    gap: var(--s1);
    width: min(100%, 320px);
    margin-inline: auto;
  }
  input[type="range"] {
    width: 100%;
    height: 40px;
    margin: 0;
    background: transparent;
    accent-color: var(--c-accent);
    appearance: none;
  }
  input[type="range"]::-webkit-slider-runnable-track {
    height: 6px;
    border-radius: var(--r-pill);
    background: var(--c-accent-soft);
  }
  input[type="range"]::-webkit-slider-thumb {
    appearance: none;
    width: 24px;
    height: 24px;
    margin-top: -9px;
    border: 3px solid var(--c-surface);
    border-radius: 50%;
    background: var(--c-accent);
    box-shadow: var(--shadow-panel);
  }
  input[type="range"]::-moz-range-track {
    height: 6px;
    border-radius: var(--r-pill);
    background: var(--c-accent-soft);
  }
  input[type="range"]::-moz-range-thumb {
    width: 18px;
    height: 18px;
    border: 3px solid var(--c-surface);
    border-radius: 50%;
    background: var(--c-accent);
    box-shadow: var(--shadow-panel);
  }
  .hint,
  .error {
    margin: 0;
    text-align: center;
    font-size: var(--fs-label);
    color: var(--c-muted);
  }
  .error {
    color: var(--c-danger);
  }
  .preview {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s3);
    font-size: var(--fs-label);
    color: var(--c-muted);
  }
  .preview canvas {
    border-radius: 50%;
    background: var(--c-avatar);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
