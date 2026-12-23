import type { TransitionConfig } from "svelte/transition";

type Motion = "scale" | "bottom" | "top" | "left" | "right" | "fade";
type Options = { motion: Motion; duration?: "base" | "slow"; backdrop?: boolean };

function curve(t: number, p1: number, p2: number) {
  return 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3;
}

/**
 * `--ease-*` のトークンを読む。トークンは `cubic-bezier(x1, y1, x2, y2)` の形に限る（ADR 0065 の決定 1）。
 * CSS の部品と JavaScript の開閉で曲線がずれないよう、ほかの形（`ease-out`、`linear()` など）は黙って直線に
 * せず、例外にする。`test/tokens.svelte.test.ts` が、今のトークンがこの形であることを確かめる。
 * 空（`tokens.css` を読んでいない、要素が文書から外れた）のときは、動きを付けないので直線にする。
 */
export function readEase(value: string) {
  if (value.trim() === "") return (x: number) => x;
  const match = /^cubic-bezier\(([^)]+)\)$/.exec(value.trim());
  const points = match?.[1].split(",").map(Number);
  if (!points || points.length !== 4 || points.some(Number.isNaN)) {
    throw new Error(`--ease-* は cubic-bezier() の形にする: ${value}`);
  }
  const [x1, y1, x2, y2] = points;

  return (x: number) => {
    if (x <= 0 || x >= 1) return x;
    let low = 0;
    let high = 1;
    // CSS ベジェ曲線は、時刻 x に対応する曲線上の点から y を読む。
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2;
      if (curve(mid, x1, x2) < x) low = mid;
      else high = mid;
    }
    return curve((low + high) / 2, y1, y2);
  };
}

/**
 * `--dur-*` のトークンを読む。`ms` か `s` の時間に限り、ほかの形は例外にする。空は 0（動かさない）。
 * 本番のビルドは CSS を縮め、`280ms` を `.28s`、`0ms` を `0s` に書き換えるので、CSS の数の書き方
 * （整数の部分を省いた小数を含む）をすべて読む。
 */
export function readDuration(value: string) {
  if (value.trim() === "") return 0;
  const match = /^(\d*\.?\d+)(ms|s)$/.exec(value.trim());
  if (!match) throw new Error(`--dur-* は ms か s の時間にする: ${value}`);
  return Number(match[1]) * (match[2] === "ms" ? 1 : 1000);
}

export function readNumber(value: string, fallback: number) {
  const text = value.trim();
  if (!text) return fallback;
  const number = Number(text);
  if (!/^[+-]?(?:[0-9]*\.)?[0-9]+(?:e[+-]?[0-9]+)?$/i.test(text) || !Number.isFinite(number)) {
    throw new Error(`動きのトークンは単位のない数にする: ${value}`);
  }
  return number;
}

const linear = (x: number) => x;

export function overlayMotion(
  node: HTMLElement,
  { motion, duration = "slow", backdrop = false }: Options,
) {
  // 遅延して方向を受け取ると、途中で開閉を反転しても同じ位置から続けられる。
  return ({ direction = "in" }: { direction?: "in" | "out" } = {}): TransitionConfig => {
    const style = getComputedStyle(node);
    const read = (name: string) => style.getPropertyValue(name).trim();
    const exiting = direction === "out";
    let milliseconds = 0;
    let ease = linear;
    let ratio = 1;
    let scale = 1;
    try {
      milliseconds = readDuration(read(`--dur-${duration}`));
      ease = readEase(read(exiting ? "--ease-exit" : "--ease-enter"));
      ratio = readNumber(read("--exit-ratio"), 1);
      scale = readNumber(read("--enter-scale"), 1);
    } catch (error) {
      // トークンが読めなくても開閉は止めない。動きを付けずに開閉し、誤りはコンソールに出す。
      // ここで投げると Svelte の transition が終わらず、閉じたダイアログが最前面に残る。
      console.error(error);
      milliseconds = 0;
    }

    return {
      duration: milliseconds * (exiting ? ratio : 1),
      easing: ease,
      css: (t, u) => {
        switch (motion) {
          case "scale":
            return `opacity: ${t}; transform: scale(${scale * u + t})`;
          case "bottom":
            return `transform: translateY(${100 * u}%)`;
          case "top":
            return `opacity: ${t}; transform: translateY(${-100 * u}%)`;
          case "left":
            return `transform: translateX(${-100 * u}%)`;
          case "right":
            return `transform: translateX(${100 * u}%)`;
          case "fade":
            return `opacity: ${t}`;
        }
      },
      // 閉じ切るまでネイティブの最前面に残し、幕には同じ進捗を渡す。
      tick: backdrop ? (t) => node.style.setProperty("--backdrop-opacity", String(t)) : undefined,
    };
  };
}
